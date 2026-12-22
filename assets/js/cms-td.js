/* Countably Many Steps, Stage 5: "Breaktime Defense", the tower defense
   game that runs on OTTO's screen. Made to look like a browser game from
   around the year 2000.

   It is meant to be nearly impossible to win fairly. The rules say to build
   on the grass, but nothing ever checks that: a tower can stand on the road,
   and slimes can't walk through towers. (Spoiler, obviously.)

   The engine (create / tick / build / ...) has no DOM in it, so it can be
   tested headless. mount() draws it on a canvas and handles input. */
(function (global) {
    'use strict';

    var COLS = 16, ROWS = 10, DT = 1 / 30;
    var START_GOLD = 50, START_LIVES = 10, WAVES = 10, WAVE_GAP = 10;

    // The map: '.' grass, '*' tree. The road is laid by WAY below.
    var MAP = [
        '...*........*...',
        '................',
        '.*..........*...',
        '.........*......',
        '................',
        '*...*......*..*.',
        '..*.........*...',
        '.......*........',
        '................',
        '..*........*..*.'
    ];
    // Road corners. It starts just off the left edge and ends at the house.
    var WAY = [[0, 1], [12, 1], [12, 4], [3, 4], [3, 8], [15, 8]];

    var TOWERS = {
        1: { name: 'Bolt', cost: 15, range: 2.3, dmg: 3, cd: 0.5, shot: 'bolt' },
        2: { name: 'Frost', cost: 25, range: 1.8, dmg: 1, cd: 0.8, shot: 'frost', slow: 1.2 },
        3: { name: 'Cannon', cost: 40, range: 2.5, dmg: 10, cd: 1.6, shot: 'ball', splash: 0.9 }
    };

    function waveDef(w) {
        var hp = Math.round(7 * Math.pow(1.55, w - 1)), list = [], i;
        var runner = w === 4 || w === 7;
        var n = 8 + 2 * w;
        for (i = 0; i < n; i++) {
            list.push(runner
                ? { kind: 'runner', hp: Math.round(hp * 0.5), speed: (1.5 + 0.1 * w) * 1.9, bounty: 1 + (w >> 1), cost: 1 }
                : { kind: 'slime', hp: hp, speed: 1.5 + 0.1 * w, bounty: 1 + (w >> 1), cost: 1 });
        }
        if (w === WAVES) list.push({ kind: 'boss', hp: 5000, speed: 0.7, bounty: 50, cost: 10, noslow: true });
        return { list: list, gap: runner ? 0.45 : 0.7 };
    }

    // Road tiles in order.
    var PATH = (function () {
        var p = [WAY[0].slice()];
        for (var i = 1; i < WAY.length; i++) {
            var a = WAY[i - 1], b = WAY[i], dx = Math.sign(b[0] - a[0]), dy = Math.sign(b[1] - a[1]);
            var x = a[0], y = a[1];
            while (x !== b[0] || y !== b[1]) { x += dx; y += dy; p.push([x, y]); }
        }
        return p;
    })();
    var ROAD = {};
    PATH.forEach(function (t, i) { ROAD[t[0] + ',' + t[1]] = i; });
    var LAST = PATH.length - 1;

    function roadIndex(x, y) { var k = x + ',' + y; return k in ROAD ? ROAD[k] : -1; }

    // Position of a slime s tiles along the road (tile centres), s may be < 0.
    function posAt(s) {
        if (s <= 0) return [PATH[0][0] + s, PATH[0][1]];
        if (s >= LAST) return PATH[LAST].slice();
        var i = Math.floor(s), f = s - i, a = PATH[i], b = PATH[i + 1];
        return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    }

    function create() {
        return {
            gold: START_GOLD, lives: START_LIVES, wave: 0, t: 0,
            towers: {}, enemies: [], shots: [], fx: [], queue: [],
            nextIn: null, over: null, kills: 0, leaks: 0
        };
    }

    function canBuild(S, x, y) {
        if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return 'off';
        if (MAP[y][x] === '*') return 'tree';
        var r = roadIndex(x, y);
        if (r === 0 || r === LAST) return 'road';     // the cave and the house
        if (S.towers[x + ',' + y]) return 'taken';
        // TODO: check that (x, y) is grass.
        return '';
    }

    function build(S, x, y, type) {
        var T = TOWERS[type], why = canBuild(S, x, y);
        if (why) return why;
        if (S.gold < T.cost) return 'gold';
        S.gold -= T.cost;
        S.towers[x + ',' + y] = { x: x, y: y, type: type, cd: 0, ang: -Math.PI / 2 };
        return '';
    }

    function sell(S, x, y) {
        var k = x + ',' + y, t = S.towers[k];
        if (!t) return 'empty';
        S.gold += Math.floor(TOWERS[t.type].cost / 2);
        delete S.towers[k];
        return '';
    }

    function sendWave(S) {
        if (S.wave >= WAVES || S.over) return false;
        S.wave++;
        var d = waveDef(S.wave), at = S.t;
        d.list.forEach(function (e, i) { S.queue.push({ at: at + i * d.gap, e: e }); });
        S.nextIn = null;
        return true;
    }

    // The road tiles ahead that have a tower on them.
    function blocked(S) {
        var b = [];
        for (var k in S.towers) { var r = ROAD[k]; if (r !== undefined) b.push(r); }
        return b.sort(function (a, c) { return a - c; });
    }

    function hurt(S, e, n) {
        if (e.dead) return;
        e.hp -= n;
        if (e.hp <= 0) {
            e.dead = true;
            S.gold += e.bounty;
            S.kills++;
            var p = posAt(e.s);
            S.fx.push({ kind: 'text', x: p[0], y: p[1], text: '+$' + e.bounty, t: 0, life: 0.9 });
            S.fx.push({ kind: 'pop', x: p[0], y: p[1], t: 0, life: 0.3 });
        }
    }

    function tick(S) {
        if (S.over) return;
        S.t += DT;

        // Spawning, and the countdown to the next wave.
        while (S.queue.length && S.queue[0].at <= S.t) {
            var q = S.queue.shift().e, e = {};
            for (var k in q) e[k] = q[k];
            e.max = e.hp; e.s = -0.6; e.slow = 0; e.wob = Math.random() * 6;
            S.enemies.push(e);
        }
        if (S.wave > 0 && S.wave < WAVES && !S.queue.length) {
            if (S.nextIn === null) S.nextIn = WAVE_GAP;
            S.nextIn -= DT;
            if (S.nextIn <= 0) sendWave(S);
        }

        // Slimes crawl along the road, and stop in front of anything on it.
        var B = blocked(S);
        S.enemies.forEach(function (e) {
            if (e.dead) return;
            var v = e.speed * (e.slow > 0 && !e.noslow ? 0.5 : 1), lim = Infinity;
            for (var i = 0; i < B.length; i++) if (B[i] - 0.55 >= e.s - 1e-6) { lim = B[i] - 0.55; break; }
            e.s = Math.min(e.s + v * DT, Math.max(e.s, lim));
            e.slow -= DT;
            if (e.s >= LAST - 0.3) {
                e.dead = true;
                S.lives -= e.cost;
                S.leaks++;
                S.fx.push({ kind: 'text', x: PATH[LAST][0], y: PATH[LAST][1] - 0.4, text: '-' + e.cost + ' \u2665', t: 0, life: 1.2, bad: true });
            }
        });

        // Towers pick the slime furthest along the road within range.
        for (var key in S.towers) {
            var t = S.towers[key], T = TOWERS[t.type];
            t.cd -= DT;
            var best = null, bs = -Infinity;
            S.enemies.forEach(function (e) {
                if (e.dead || e.s < 0) return;
                var p = posAt(e.s), dx = p[0] - t.x, dy = p[1] - t.y;
                if (dx * dx + dy * dy <= T.range * T.range && e.s > bs) { best = e; bs = e.s; }
            });
            if (!best) continue;
            var bp = posAt(best.s);
            t.ang = Math.atan2(bp[1] - t.y, bp[0] - t.x);
            if (t.cd > 0) continue;
            t.cd = T.cd;
            S.shots.push({ kind: T.shot, x: t.x, y: t.y, target: best, tx: bp[0], ty: bp[1], dmg: T.dmg, T: T,
                           speed: T.shot === 'ball' ? 6 : 10 });
        }

        // Shots fly. Bolts and frost home in; cannonballs land where they aimed.
        S.shots = S.shots.filter(function (b) {
            if (b.kind !== 'ball') {
                if (b.target.dead) return false;
                var p = posAt(b.target.s); b.tx = p[0]; b.ty = p[1];
            }
            var dx = b.tx - b.x, dy = b.ty - b.y, d = Math.sqrt(dx * dx + dy * dy), step = b.speed * DT;
            if (d > step) { b.x += dx / d * step; b.y += dy / d * step; return true; }
            if (b.kind === 'ball') {
                S.fx.push({ kind: 'boom', x: b.tx, y: b.ty, r: b.T.splash, t: 0, life: 0.35 });
                S.enemies.forEach(function (e) {
                    if (e.dead) return;
                    var p = posAt(e.s), ex = p[0] - b.tx, ey = p[1] - b.ty;
                    if (ex * ex + ey * ey <= b.T.splash * b.T.splash) hurt(S, e, b.dmg);
                });
            } else {
                if (b.kind === 'frost') b.target.slow = b.T.slow;
                hurt(S, b.target, b.dmg);
            }
            return false;
        });

        S.enemies = S.enemies.filter(function (e) { return !e.dead; });
        S.fx = S.fx.filter(function (f) { f.t += DT; return f.t < f.life; });

        if (S.lives <= 0) { S.lives = 0; S.over = 'lose'; }
        else if (S.wave === WAVES && !S.queue.length && !S.enemies.length) S.over = 'win';
    }

    /* --- Drawing --------------------------------------------------------- */

    var FONT = 'Verdana, Tahoma, Geneva, "DejaVu Sans", sans-serif';

    // A little seeded noise, so the grass looks the same every frame.
    function hash(x, y, n) {
        var h = (x * 374761393 + y * 668265263 + n * 2246822519) | 0;
        h = (h ^ (h >>> 13)) * 1274126177 | 0;
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    }

    function mount(canvas, opts) {
        opts = opts || {};
        var S = create(), ctx = canvas.getContext('2d');
        // The top bar, the map and the button bar sit together as one block
        // (fx, fy, fw), centred in the canvas.
        var W = 0, H = 0, tile = 16, ox = 0, oy = 0, topH = 26, botH = 46, dpr = 1, fx = 0, fy = 0, fw = 0;
        var tool = 1, speed = 1, hover = null, intro = true, msg = '', msgT = 0, buttons = [];
        var raf = 0, last = 0, acc = 0, ended = false, alive = true;

        function layout() {
            var r = canvas.getBoundingClientRect();
            dpr = window.devicePixelRatio || 1;
            W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
            canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.imageSmoothingEnabled = false;
            botH = W < 520 ? 58 : 46;
            tile = Math.max(8, Math.floor(Math.min(W / COLS, (H - topH - botH) / ROWS)));
            fw = tile * COLS;
            fx = ox = Math.floor((W - fw) / 2);
            fy = Math.floor((H - topH - botH - tile * ROWS) / 2);
            oy = fy + topH;
        }

        function say(text) { msg = text; msgT = 2.2; }

        function R(x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
        // Raised (or pressed) grey box, like every button in 2000.
        function bevel(x, y, w, h, down, face) {
            R(x, y, w, h, face || '#c3c3c3');
            R(x, y, w, 1, down ? '#404040' : '#ffffff'); R(x, y, 1, h, down ? '#404040' : '#ffffff');
            R(x, y + h - 1, w, 1, down ? '#ffffff' : '#404040'); R(x + w - 1, y, 1, h, down ? '#ffffff' : '#404040');
            R(x + 1, y + h - 2, w - 2, 1, down ? '#dfdfdf' : '#808080'); R(x + w - 2, y + 1, 1, h - 2, down ? '#dfdfdf' : '#808080');
        }
        function text(s, x, y, size, color, align, outline) {
            ctx.font = 'bold ' + size + 'px ' + FONT;
            ctx.textAlign = align || 'left';
            ctx.textBaseline = 'middle';
            if (outline) { ctx.lineWidth = 3; ctx.strokeStyle = outline; ctx.lineJoin = 'round'; ctx.strokeText(s, x, y); }
            ctx.fillStyle = color;
            ctx.fillText(s, x, y);
        }
        function tx(x) { return ox + x * tile; }
        function ty(y) { return oy + y * tile; }

        function drawTile(x, y) {
            var X = tx(x), Y = ty(y), u = tile / 8, r = roadIndex(x, y);
            if (r >= 0) {
                R(X, Y, tile, tile, '#c79d5e');
                var up = roadIndex(x, y - 1) >= 0, dn = roadIndex(x, y + 1) >= 0, lf = roadIndex(x - 1, y) >= 0 || (r === 0), rt = roadIndex(x + 1, y) >= 0;
                if (!up) R(X, Y, tile, u * 0.75, '#9c7440');
                if (!dn) R(X, Y + tile - u * 0.75, tile, u * 0.75, '#9c7440');
                if (!lf) R(X, Y, u * 0.75, tile, '#9c7440');
                if (!rt) R(X + tile - u * 0.75, Y, u * 0.75, tile, '#9c7440');
                for (var i = 0; i < 3; i++) R(X + (1 + hash(x, y, i) * 5.5) * u, Y + (1 + hash(y, x, i) * 5.5) * u, u * 0.7, u * 0.6, i ? '#dbb87e' : '#a98048');
                return;
            }
            R(X, Y, tile, tile, (x + y) % 2 ? '#58a83a' : '#52a035');
            for (var j = 0; j < 2; j++) R(X + hash(x, y, j + 7) * 6.5 * u, Y + hash(y, x, j + 7) * 6.5 * u, u * 0.5, u, '#3f8a2a');
            if (MAP[y][x] === '*') {
                R(X + 3.5 * u, Y + 5 * u, u, 2.5 * u, '#6b4423');
                ctx.fillStyle = '#2e6b1f';
                ctx.beginPath(); ctx.arc(X + 4 * u, Y + 3.6 * u, 2.9 * u, 0, 7); ctx.fill();
                ctx.fillStyle = '#3d8a2a';
                ctx.beginPath(); ctx.arc(X + 3.3 * u, Y + 2.9 * u, 1.5 * u, 0, 7); ctx.fill();
            }
        }

        function drawCave() {
            var X = tx(0), Y = ty(PATH[0][1]), u = tile / 8;
            R(X, Y - u, 2.5 * u, tile + 2 * u, '#6f6a62');
            R(X, Y + u, 1.6 * u, tile - 2 * u, '#1d1a16');
        }
        function drawHouse() {
            var p = PATH[LAST], X = tx(p[0]), Y = ty(p[1]), u = tile / 8;
            R(X + u, Y + 3.5 * u, 6 * u, 4 * u, '#e9dcc0');
            R(X + 3.3 * u, Y + 5 * u, 1.6 * u, 2.5 * u, '#7a4a25');
            R(X + 1.6 * u, Y + 4.4 * u, 1.2 * u, 1.2 * u, '#7fc7ff');
            ctx.fillStyle = '#c0392b';
            ctx.beginPath(); ctx.moveTo(X + 0.2 * u, Y + 3.8 * u); ctx.lineTo(X + 4 * u, Y + 0.6 * u); ctx.lineTo(X + 7.8 * u, Y + 3.8 * u); ctx.fill();
        }

        function drawTower(t, ghost) {
            var X = tx(t.x), Y = ty(t.y), u = tile / 8, cx = X + tile / 2, cy = Y + tile / 2;
            ctx.globalAlpha = ghost ? 0.55 : 1;
            R(X + u, Y + u, 6 * u, 6 * u, '#8d8d8d');
            R(X + u, Y + u, 6 * u, u * 0.6, '#c9c9c9'); R(X + u, Y + u, u * 0.6, 6 * u, '#c9c9c9');
            R(X + u, Y + 6.4 * u, 6 * u, u * 0.6, '#4f4f4f'); R(X + 6.4 * u, Y + u, u * 0.6, 6 * u, '#4f4f4f');
            var a = t.ang;
            if (t.type === 1) {
                R(X + 2.2 * u, Y + 2.2 * u, 3.6 * u, 3.6 * u, '#9a6a3a');
                ctx.strokeStyle = '#3a240f'; ctx.lineWidth = Math.max(1.5, u * 0.7);
                ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * 3.2 * u, cy + Math.sin(a) * 3.2 * u); ctx.stroke();
                ctx.strokeStyle = '#e8d6a8'; ctx.lineWidth = Math.max(1, u * 0.4);
                ctx.beginPath(); ctx.arc(cx, cy, 1.8 * u, a - 1.2, a + 1.2); ctx.stroke();
            } else if (t.type === 2) {
                ctx.fillStyle = '#8fdcff';
                ctx.beginPath(); ctx.moveTo(cx, Y + 1.4 * u); ctx.lineTo(X + 6 * u, cy); ctx.lineTo(cx, Y + 6.6 * u); ctx.lineTo(X + 2 * u, cy); ctx.fill();
                ctx.fillStyle = '#e8f8ff';
                ctx.beginPath(); ctx.moveTo(cx, Y + 2.2 * u); ctx.lineTo(cx + 1.2 * u, cy); ctx.lineTo(cx, cy); ctx.fill();
            } else {
                ctx.fillStyle = '#2a2a2a';
                ctx.beginPath(); ctx.arc(cx, cy, 2.3 * u, 0, 7); ctx.fill();
                ctx.strokeStyle = '#1a1a1a'; ctx.lineWidth = Math.max(2, 1.6 * u);
                ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * 3.4 * u, cy + Math.sin(a) * 3.4 * u); ctx.stroke();
                R(cx - 0.9 * u, cy - 1.3 * u, 0.8 * u, 0.8 * u, '#6a6a6a');
            }
            ctx.globalAlpha = 1;
        }

        function drawEnemy(e) {
            var p = posAt(e.s), cx = tx(p[0]) + tile / 2, cy = ty(p[1]) + tile / 2, u = tile / 8;
            var r = (e.kind === 'boss' ? 3.4 : e.kind === 'runner' ? 1.7 : 2.3) * u;
            var bob = Math.sin(S.t * 8 + e.wob) * 0.4 * u;
            var col = e.kind === 'boss' ? '#b3202a' : e.kind === 'runner' ? '#f0c419' : ['#7ed957', '#a55fd6', '#e8794a', '#4fb0e0'][S.wave % 4];
            if (e.slow > 0 && !e.noslow) col = '#9fd8ff';
            ctx.fillStyle = 'rgba(0,0,0,0.25)';
            ctx.beginPath(); ctx.ellipse(cx, cy + r * 0.8, r, r * 0.35, 0, 0, 7); ctx.fill();
            ctx.fillStyle = col;
            ctx.beginPath(); ctx.ellipse(cx, cy + bob, r, r * 0.85, 0, 0, 7); ctx.fill();
            R(cx - r * 0.45, cy - r * 0.3 + bob, Math.max(2, u * 0.8), Math.max(2, u * 0.8), '#fff');
            R(cx + r * 0.15, cy - r * 0.3 + bob, Math.max(2, u * 0.8), Math.max(2, u * 0.8), '#fff');
            R(cx - r * 0.35, cy - r * 0.2 + bob, Math.max(1, u * 0.4), Math.max(1, u * 0.4), '#000');
            R(cx + r * 0.25, cy - r * 0.2 + bob, Math.max(1, u * 0.4), Math.max(1, u * 0.4), '#000');
            if (e.kind === 'boss') {
                ctx.fillStyle = '#ffd23f';
                ctx.beginPath(); ctx.moveTo(cx - r * 0.6, cy - r * 0.7); ctx.lineTo(cx - r * 0.6, cy - r * 1.3); ctx.lineTo(cx - r * 0.2, cy - r * 0.95);
                ctx.lineTo(cx, cy - r * 1.4); ctx.lineTo(cx + r * 0.2, cy - r * 0.95); ctx.lineTo(cx + r * 0.6, cy - r * 1.3); ctx.lineTo(cx + r * 0.6, cy - r * 0.7); ctx.fill();
            }
            if (e.hp < e.max) {
                var bw = Math.max(tile * 0.7, r * 2);
                R(cx - bw / 2, cy - r - 4 * u / 2 - 3, bw, 3, '#300');
                R(cx - bw / 2, cy - r - 4 * u / 2 - 3, bw * Math.max(0, e.hp / e.max), 3, e.hp / e.max > 0.4 ? '#3f3' : '#f33');
            }
        }

        function drawShot(b) {
            var X = tx(b.x) + tile / 2, Y = ty(b.y) + tile / 2, u = tile / 8;
            if (b.kind === 'ball') { ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(X, Y, 0.9 * u, 0, 7); ctx.fill(); }
            else if (b.kind === 'frost') R(X - u * 0.6, Y - u * 0.6, u * 1.2, u * 1.2, '#cfefff');
            else {
                var a = Math.atan2(b.ty - b.y, b.tx - b.x);
                ctx.strokeStyle = '#2b1a0a'; ctx.lineWidth = Math.max(1, u * 0.45);
                ctx.beginPath(); ctx.moveTo(X - Math.cos(a) * 1.6 * u, Y - Math.sin(a) * 1.6 * u); ctx.lineTo(X + Math.cos(a) * 1.2 * u, Y + Math.sin(a) * 1.2 * u); ctx.stroke();
            }
        }

        function drawFx(f) {
            var X = tx(f.x) + tile / 2, Y = ty(f.y) + tile / 2, k = f.t / f.life;
            if (f.kind === 'boom') {
                ctx.fillStyle = 'rgba(255,' + Math.round(200 - 120 * k) + ',40,' + (0.8 - 0.8 * k) + ')';
                ctx.beginPath(); ctx.arc(X, Y, f.r * tile * (0.4 + 0.6 * k), 0, 7); ctx.fill();
            } else if (f.kind === 'pop') {
                ctx.strokeStyle = 'rgba(255,255,255,' + (1 - k) + ')'; ctx.lineWidth = 2;
                ctx.beginPath(); ctx.arc(X, Y, tile * 0.2 + tile * 0.3 * k, 0, 7); ctx.stroke();
            } else {
                ctx.globalAlpha = 1 - k;
                text(f.text, X, Y - k * tile * 0.8, Math.max(10, Math.round(tile * 0.36)), f.bad ? '#ff5050' : '#ffe14d', 'center', '#000');
                ctx.globalAlpha = 1;
            }
        }

        function drawHud() {
            var g = ctx.createLinearGradient(0, fy, 0, fy + topH);
            g.addColorStop(0, '#3654a8'); g.addColorStop(1, '#16255c');
            ctx.fillStyle = g; ctx.fillRect(fx, fy, fw, topH);
            R(fx, fy + topH - 1, fw, 1, '#0a1230');
            var fs = fw < 420 ? 11 : 12, x = fx + 8, mid = fy + topH / 2;
            var parts = [['WAVE ' + S.wave + '/' + WAVES, '#fff'], ['\u2665 ' + S.lives, '#ff7a8a'], ['$' + S.gold, '#ffe14d']];
            parts.forEach(function (p) {
                text(p[0], x, mid, fs, p[1], 'left', '#000');
                ctx.font = 'bold ' + fs + 'px ' + FONT;
                x += ctx.measureText(p[0]).width + (fw < 420 ? 12 : 22);
            });
            var right = S.wave === 0 ? 'SPACE: START' : S.wave >= WAVES ? 'LAST WAVE!' : S.nextIn !== null ? 'NEXT WAVE: ' + Math.ceil(S.nextIn) : 'WAVE INCOMING';
            text(right, fx + fw - 8, mid, fs, '#cfe0ff', 'right', '#000');
        }

        function drawBar() {
            var y = oy + tile * ROWS;
            R(fx, y, fw, botH, '#bdbdbd'); R(fx, y, fw, 1, '#fff');
            var narrow = fw < 520, items = [
                { id: 1, label: narrow ? 'Bolt' : '[1] Bolt', sub: '$' + TOWERS[1].cost },
                { id: 2, label: narrow ? 'Frost' : '[2] Frost', sub: '$' + TOWERS[2].cost },
                { id: 3, label: narrow ? 'Cannon' : '[3] Cannon', sub: '$' + TOWERS[3].cost },
                { id: 'sell', label: narrow ? 'Sell' : '[S] Sell', sub: 'half back' },
                { id: 'wave', label: narrow ? 'Wave' : '[Space] Wave', sub: S.wave >= WAVES ? '-' : 'send now' },
                { id: 'speed', label: narrow ? 'x' + speed : '[F] Speed', sub: narrow ? 'speed' : 'x' + speed }
            ];
            var gap = 4, bw = (fw - 8 - gap * (items.length - 1)) / items.length, bh = botH - 10;
            buttons = [];
            items.forEach(function (it, i) {
                var bx = fx + 4 + i * (bw + gap), by = y + 5, down = it.id === tool;
                var poor = typeof it.id === 'number' && S.gold < TOWERS[it.id].cost;
                bevel(bx, by, bw, bh, down, down ? '#d8d8d8' : '#c3c3c3');
                var fs = narrow ? 10 : 11;
                text(it.label, bx + bw / 2 + (down ? 1 : 0), by + bh * 0.36 + (down ? 1 : 0), fs, poor ? '#808080' : '#000', 'center');
                text(it.sub, bx + bw / 2 + (down ? 1 : 0), by + bh * 0.74 + (down ? 1 : 0), fs - 1, poor ? '#a05050' : '#24408e', 'center');
                buttons.push({ id: it.id, x: bx, y: by, w: bw, h: bh });
            });
        }

        function drawOverlay(lines, title, color) {
            var bw = Math.min(W - 24, 440), lh = Math.max(15, Math.round(tile * 0.5)), fs = W < 420 ? 11 : 12;
            ctx.font = 'bold ' + fs + 'px ' + FONT;
            var wrapped = [];
            lines.forEach(function (l) {
                var words = l.split(' '), line = '';
                words.forEach(function (w) {
                    var nx = line ? line + ' ' + w : w;
                    if (line && ctx.measureText(nx).width > bw - 28) { wrapped.push(line); line = w; } else line = nx;
                });
                wrapped.push(line);
            });
            var tfs = Math.min(30, Math.round(W / 16)), bh = 30 + tfs + wrapped.length * lh + 16;
            var bx = (W - bw) / 2, by = oy + (tile * ROWS - bh) / 2;
            ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(ox, oy, tile * COLS, tile * ROWS);
            bevel(bx, by, bw, bh, false, '#c3c3c3');
            var g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
            g.addColorStop(0, '#0a246a'); g.addColorStop(1, '#a6caf0');
            ctx.fillStyle = g; ctx.fillRect(bx + 3, by + 3, bw - 6, tfs + 14);
            text(title, bx + bw / 2, by + 3 + (tfs + 14) / 2, tfs, color || '#ffe14d', 'center', '#000');
            wrapped.forEach(function (l, i) { text(l, bx + bw / 2, by + 26 + tfs + i * lh + lh / 2, fs, '#000', 'center'); });
        }

        function draw() {
            ctx.clearRect(0, 0, W, H);
            for (var y = 0; y < ROWS; y++) for (var x = 0; x < COLS; x++) drawTile(x, y);
            drawCave(); drawHouse();
            if (hover && !intro && !S.over) {
                var hx = hover[0], hy = hover[1], tt = S.towers[hx + ',' + hy];
                if (typeof tool === 'number' && !tt) {
                    var T = TOWERS[tool], ok = !canBuild(S, hx, hy) && S.gold >= T.cost;
                    ctx.fillStyle = ok ? 'rgba(255,255,255,0.16)' : 'rgba(255,60,60,0.16)';
                    ctx.beginPath(); ctx.arc(tx(hx) + tile / 2, ty(hy) + tile / 2, T.range * tile, 0, 7); ctx.fill();
                    if (!canBuild(S, hx, hy)) drawTower({ x: hx, y: hy, type: tool, ang: -Math.PI / 2 }, true);
                }
                ctx.strokeStyle = tool === 'sell' ? '#ff5050' : '#ffffff'; ctx.lineWidth = 2;
                ctx.strokeRect(tx(hx) + 1, ty(hy) + 1, tile - 2, tile - 2);
                if (tt) {
                    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
                    ctx.beginPath(); ctx.arc(tx(hx) + tile / 2, ty(hy) + tile / 2, TOWERS[tt.type].range * tile, 0, 7); ctx.stroke();
                }
            }
            for (var k in S.towers) drawTower(S.towers[k]);
            S.enemies.forEach(drawEnemy);
            S.shots.forEach(drawShot);
            S.fx.forEach(drawFx);
            if (msgT > 0) text(msg, ox + tile * COLS / 2, oy + tile * ROWS - 12, W < 420 ? 11 : 13, '#fff', 'center', '#000');
            drawHud();
            drawBar();
            if (intro) {
                drawOverlay([
                    'Stop the slimes before they reach your house.',
                    'Build towers on the grass: pick one below, then click a tile.',
                    'Bolt shoots fast. Frost slows. Cannon hits a whole crowd.',
                    'You can sell a tower for half its price.',
                    'Ten waves. Press Space or Wave when you are ready.',
                    '(Click to close this box.)'
                ], 'BREAKTIME DEFENSE');
            } else if (S.over) {
                drawOverlay(S.over === 'win'
                    ? ['All ten waves stopped. Your house is safe.', 'Press Enter to continue.']
                    : ['The slimes got into your house.', 'Press Enter to continue.'],
                    S.over === 'win' ? 'YOU WIN!' : 'GAME OVER', S.over === 'win' ? '#ffe14d' : '#ff5050');
            }
        }

        function frame(now) {
            if (!alive) return;
            var el = Math.min(0.1, (now - (last || now)) / 1000);
            last = now;
            if (!intro && !S.over) {
                acc += el * speed;
                while (acc >= DT) { tick(S); acc -= DT; }
            }
            if (msgT > 0) msgT -= el;
            draw();
            if (S.over && !ended) { ended = true; if (opts.onEnd) opts.onEnd(S.over === 'win', S); }
            raf = requestAnimationFrame(frame);
        }

        function act(id) {
            if (S.over) return;
            if (intro) { intro = false; if (id !== 'wave') return; }
            if (id === 'wave') {
                if (!sendWave(S)) say(S.wave >= WAVES ? 'That was the last wave.' : '');
            } else if (id === 'speed') speed = speed === 1 ? 2 : speed === 2 ? 4 : 1;
            else tool = id;
        }

        function clickAt(px, py) {
            if (S.over) return;
            for (var i = 0; i < buttons.length; i++) {
                var b = buttons[i];
                if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) { act(b.id); return; }
            }
            if (intro) { intro = false; return; }
            var x = Math.floor((px - ox) / tile), y = Math.floor((py - oy) / tile);
            if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return;
            if (tool === 'sell') {
                if (sell(S, x, y)) say('Nothing to sell there.');
                return;
            }
            if (S.towers[x + ',' + y]) { say('Already a tower there. Use Sell to remove it.'); return; }
            var why = build(S, x, y, tool);
            if (why === 'gold') say('Not enough gold!');
            else if (why === 'tree') say('There is a tree in the way.');
            else if (why === 'road') say('You can\u2019t build there.');
        }

        function pt(e) {
            var r = canvas.getBoundingClientRect();
            return [e.clientX - r.left, e.clientY - r.top];
        }
        function onMove(e) {
            var p = pt(e), x = Math.floor((p[0] - ox) / tile), y = Math.floor((p[1] - oy) / tile);
            hover = x >= 0 && y >= 0 && x < COLS && y < ROWS ? [x, y] : null;
        }
        function onDown(e) { var p = pt(e); onMove(e); clickAt(p[0], p[1]); }
        function onLeave() { hover = null; }

        canvas.addEventListener('pointermove', onMove);
        canvas.addEventListener('pointerdown', onDown);
        canvas.addEventListener('pointerleave', onLeave);

        layout();
        raf = requestAnimationFrame(frame);

        return {
            state: S,
            key: function (k) {
                if (k === '1' || k === '2' || k === '3') act(+k);
                else if (k === 's' || k === '4' || k === 'Delete' || k === 'Backspace') act('sell');
                else if (k === ' ' || k === 'n') act('wave');
                else if (k === 'f') act('speed');
                else if (k === 'Escape') intro = false;
                else return false;
                return true;
            },
            resize: layout,
            stop: function () {
                alive = false;
                cancelAnimationFrame(raf);
                canvas.removeEventListener('pointermove', onMove);
                canvas.removeEventListener('pointerdown', onDown);
                canvas.removeEventListener('pointerleave', onLeave);
            }
        };
    }

    global.CMS_TD = {
        COLS: COLS, ROWS: ROWS, MAP: MAP, PATH: PATH, TOWERS: TOWERS, WAVES: WAVES,
        create: create, tick: tick, build: build, sell: sell, sendWave: sendWave, canBuild: canBuild,
        roadIndex: roadIndex, posAt: posAt, mount: mount
    };
})(typeof window !== 'undefined' ? window : globalThis);
