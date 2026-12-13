/* Countably Many Steps: an interactive fiction with some other things in it.

   Stage 0  (no title)          after dinner, a chatbot on a wall
   Stage 1  The Street          a city at night; the way out is north
   Stage 2  The Market at Noon  shops with games: NIM, Chomp, Mastermind
   Stage 3  The Hotel           countable or not, then two guards and two doors
   Stage 4  The Ballroom        find a partner, then a turn-based dance
   Stage 5  Under construction

   Text and places live in /assets/js/cms-world.js. The how-to-play page is
   /countably-many-steps/; keep its rules in sync with the tuning below.

   Mounted into <div id="cms">. Progress (the current stage) is saved in
   localStorage under "cms.v1". */
(function () {
    'use strict';

    var W = window.CMS_WORLD;
    var root = document.getElementById('cms');
    if (!root || !W) return;

    /* --- Tuning ---------------------------------------------------------- */

    var SAVE_KEY = 'cms.v1';
    var HOWTO = '/countably-many-steps/';
    var CHAT_TURNS = 5;            // stage 0: chats before you get dizzy
    var SHOP_SLIP = 0.04;          // stage 2: chance an owner misses a winning move
    var MM_GUESSES = 8;            // stage 2: Mastermind guesses
    var HOTEL_GOAL = 5;            // stage 3: groups to handle
    var NOTICE_TURNS = 3;          // stage 4: turns you have to ask someone who noticed you
    var DANCE_LIVES = 3;
    var BACKLEAD_COST = 0.5;
    var BLIND_LEAD = 0.15;         // follow: chance your leader leads without looking
    var FW = 13, FH = 9;           // dance floor, in tiles

    /* --- DOM ------------------------------------------------------------- */

    root.innerHTML =
        '<div class="cms-screen">' +
            '<div class="cms-out" aria-live="polite"></div>' +
            '<canvas class="cms-canvas" hidden></canvas>' +
        '</div>' +
        '<div class="cms-hud" hidden></div>' +
        '<div class="cms-pad" hidden>' +
            '<button type="button" data-act="left" aria-label="Step left">←</button>' +
            '<button type="button" data-act="up" aria-label="Step up">↑</button>' +
            '<button type="button" data-act="down" aria-label="Step down">↓</button>' +
            '<button type="button" data-act="right" aria-label="Step right">→</button>' +
            '<button type="button" data-act="place">Step in place <span class="cms-key">Space</span></button>' +
            '<button type="button" data-act="wait">Wait <span class="cms-key">Z</span></button>' +
        '</div>' +
        '<form class="cms-form" autocomplete="off">' +
            '<label class="cms-prompt" for="cms-in">&gt;</label>' +
            '<input id="cms-in" class="cms-in" type="text" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="send">' +
            '<button type="submit" class="cms-go">Enter</button>' +
        '</form>';

    var outEl = root.querySelector('.cms-out');
    var canvas = root.querySelector('.cms-canvas');
    var hud = root.querySelector('.cms-hud');
    var pad = root.querySelector('.cms-pad');
    var form = root.querySelector('.cms-form');
    var promptEl = root.querySelector('.cms-prompt');
    var input = root.querySelector('.cms-in');
    var goBtn = root.querySelector('.cms-go');

    /* --- Helpers --------------------------------------------------------- */

    function rand(n) { return Math.floor(Math.random() * n); }
    function pick(a) { return a[rand(a.length)]; }
    function shuffle(a) {
        for (var i = a.length - 1; i > 0; i--) { var j = rand(i + 1), t = a[i]; a[i] = a[j]; a[j] = t; }
        return a;
    }
    function esc(s) {
        return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    // `code` and *emphasis*, after escaping.
    function fmt(s) {
        return esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*([^*\s][^*]*)\*/g, '<em>$1</em>');
    }

    var store = {
        load: function () { try { return JSON.parse(localStorage.getItem(SAVE_KEY)) || null; } catch (e) { return null; } },
        save: function (o) { try { localStorage.setItem(SAVE_KEY, JSON.stringify(o)); } catch (e) { /* private mode */ } }
    };

    function scrollOut() { outEl.scrollTop = outEl.scrollHeight; }
    function out(html, cls) {
        var p = document.createElement('p');
        if (cls) p.className = cls;
        p.innerHTML = html;
        outEl.appendChild(p);
        while (outEl.childNodes.length > 400) outEl.removeChild(outEl.firstChild);
        scrollOut();
    }
    function say(text, cls) { out(fmt(text), cls); }
    function sayAll(lines, cls) { lines.forEach(function (l) { say(l, cls); }); }
    function heading(text) { out(esc(text), 'cms-place'); }
    function hint(text) { say(text, 'cms-hint'); }
    function screenSays(text) { out(esc(text), 'cms-term'); }
    function pre(text, cls) {
        var el = document.createElement('pre');
        el.className = cls || 'cms-pre';
        el.textContent = text;
        outEl.appendChild(el);
        scrollOut();
    }
    function clearOut() { outEl.innerHTML = ''; }

    /* --- Game state ------------------------------------------------------ */

    // mode: text (typing commands), title (stage card), pause (waiting for
    // Enter), dance, end (under construction).
    var G = { stage: 0, mode: 'text', st: {}, inv: [], pending: null, confirmRestart: false, fallbacks: 0 };

    function setPrompt(label, placeholder, button) {
        promptEl.textContent = label;
        input.placeholder = placeholder || '';
        goBtn.textContent = button || 'Enter';
    }

    function showScreen(which) {
        // which: 'out' | 'canvas'
        outEl.hidden = which !== 'out';
        canvas.hidden = which !== 'canvas';
    }

    function pause(fn, label) {
        hint(label || '(Press Enter to continue.)');
        G.mode = 'pause';
        G.pending = fn;
        setPrompt('', 'Press Enter to continue', 'Continue');
    }

    function textMode(label) {
        G.mode = 'text';
        setPrompt(label || '>', '', 'Enter');
    }

    function hasItem(name) { return G.inv.indexOf(name) >= 0; }
    function addItem(name) { if (!hasItem(name)) G.inv.push(name); }
    function dropItem(name) { G.inv = G.inv.filter(function (n) { return n !== name; }); }

    /* --- Stage cards ----------------------------------------------------- */

    var CARDS = {
        1: { name: 'The Street', cmds: [
                ['north / n', 'also s, e, w, ne, nw, se, sw'],
                ['look / l', 'look around again'],
                ['examine [thing] / x', 'look closely at something'],
                ['get [item] / pick up', 'take something with you'],
                ['inventory / i', 'what you are carrying']] },
        2: { name: 'The Market at Noon', cmds: [
                ['n, ne, e, se, s, sw, w, nw', 'walk around'],
                ['enter / go in', 'go into a shop'],
                ['leave', 'step back outside'],
                ['look / l', 'look around again'],
                ['help', 'these commands again']],
             note: 'Shopkeepers explain their own games.' },
        3: { name: 'The Hotel', cmds: [
                ['open [thing]', 'open a door, or anything else'],
                ['give [item]', 'give the item to whoever needs it'],
                ['say [words]', 'say something out loud'],
                ['ask [someone] [question]', 'ask a question'],
                ['get [item]', 'take something'],
                ['use [item]', 'use something you carry']] },
        4: { name: 'The Ballroom', cmds: [
                ['wear [item]', 'put something on'],
                ['wait / z', 'let a moment pass'],
                ['ask [someone] to dance', 'ask for a dance'],
                ['← ↑ → ↓', 'while dancing: step that way'],
                ['Space', 'while dancing: step in place'],
                ['Z', 'while dancing: wait out a beat']] },
        5: { name: 'Under construction', lines: [
                'The rest of the evening is still being built.',
                'Thank you for dancing.'],
             foot: 'Type restart to start over from the beginning.' }
    };

    function cssVar(name, fallback) {
        var v = getComputedStyle(root).getPropertyValue(name).trim();
        return v || fallback;
    }

    function sizeCanvas() {
        var r = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
        var w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        var ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        return { ctx: ctx, w: w, h: h };
    }

    // Fill text centered at (x, y), wrapped to maxW. Returns the y after the last line.
    function wrapFill(ctx, text, x, y, maxW, lineH) {
        var words = text.split(' '), line = '';
        words.forEach(function (w) {
            var next = line ? line + ' ' + w : w;
            if (line && ctx.measureText(next).width > maxW) { ctx.fillText(line, x, y); y += lineH; line = w; }
            else line = next;
        });
        if (line) ctx.fillText(line, x, y);
        return y;
    }

    function drawCard(n) {
        var c = CARDS[n], s = sizeCanvas(), ctx = s.ctx, w = s.w, h = s.h;
        var serif = cssVar('--serif', 'Georgia, serif'), mono = cssVar('--mono', 'monospace');
        var accent = cssVar('--accent', '#caeaea'), fg = cssVar('--fg', '#e4e1da'), muted = cssVar('--muted', '#9a968e');
        var narrow = w < 520, big = Math.max(26, Math.min(46, w / 13));
        var rows = c.cmds || [], lines = c.lines || [];
        var rowH = narrow ? 44 : 27;
        var blockH = 34 + big + 30 + (rows.length ? 28 + rows.length * rowH : lines.length * 28) + (c.note ? 26 : 0) + 64;
        var y = Math.max(20, (h - blockH) / 2);

        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = muted;
        ctx.font = '600 14px ' + serif;
        y += 16;
        ctx.fillText(n === 5 ? 'THE END, FOR NOW' : 'STAGE ' + n, w / 2, y);
        y += big + 12;
        ctx.fillStyle = accent;
        ctx.font = '700 ' + big + 'px ' + serif;
        ctx.fillText(c.name, w / 2, y);
        y += 20;
        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.beginPath(); ctx.moveTo(w / 2 - 60, y); ctx.lineTo(w / 2 + 60, y); ctx.stroke();
        y += 30;

        if (rows.length) {
            ctx.fillStyle = muted;
            ctx.font = 'italic 15px ' + serif;
            ctx.fillText('Commands you may need', w / 2, y);
            y += 28;
            rows.forEach(function (r) {
                if (narrow) {
                    ctx.textAlign = 'center';
                    ctx.fillStyle = accent; ctx.font = '13px ' + mono;
                    ctx.fillText(r[0], w / 2, y);
                    ctx.fillStyle = fg; ctx.font = '15px ' + serif;
                    ctx.fillText(r[1], w / 2, y + 18);
                } else {
                    ctx.textAlign = 'right';
                    ctx.fillStyle = accent; ctx.font = '13px ' + mono;
                    ctx.fillText(r[0], w / 2 - 10, y);
                    ctx.textAlign = 'left';
                    ctx.fillStyle = fg; ctx.font = '16px ' + serif;
                    ctx.fillText(r[1], w / 2 + 10, y);
                }
                y += rowH;
            });
            ctx.textAlign = 'center';
        }
        lines.forEach(function (l) {
            ctx.fillStyle = fg; ctx.font = '17px ' + serif;
            y = wrapFill(ctx, l, w / 2, y, w - 32, 24) + 28;
        });
        if (c.note) {
            ctx.fillStyle = fg; ctx.font = 'italic 15px ' + serif;
            y = wrapFill(ctx, c.note, w / 2, y, w - 32, 20) + 26;
        }
        y += 12;
        ctx.fillStyle = muted;
        ctx.font = 'italic 14px ' + serif;
        y = wrapFill(ctx, c.foot || 'Not every command is here. For all of them, see How to play below.', w / 2, y, w - 32, 19);
        if (n !== 5) {
            y += 30;
            ctx.fillStyle = accent;
            ctx.font = '600 16px ' + serif;
            ctx.fillText('Press Enter to begin', w / 2, y);
        }
    }

    function showCard(n) {
        G.mode = n === 5 ? 'end' : 'title';
        G.card = n;
        hud.hidden = true; pad.hidden = true; form.hidden = false;
        showScreen('canvas');
        drawCard(n);
        if (n === 5) setPrompt('>', 'Type restart to start over', 'Enter');
        else setPrompt('', 'Press Enter to begin', 'Begin');
    }

    function redraw() {
        if (canvas.hidden) return;
        if (G.mode === 'dance') drawFloor();
        else if (G.card) drawCard(G.card);
    }

    /* --- Stage flow ------------------------------------------------------ */

    function enterStage(n) {
        G.stage = n;
        G.st = {};
        G.inv = [];
        G.fallbacks = 0;
        store.save({ stage: n });
        clearOut();
        if (n === 0) { G.card = null; showScreen('out'); STAGES[0].start(); }
        else showCard(n);
    }

    function beginStage() {
        G.card = null;
        showScreen('out');
        clearOut();
        STAGES[G.stage].start(false);
    }

    // After a failure: back to the start of the same stage, without the card.
    function retryStage() {
        G.st = {};
        G.inv = [];
        clearOut();
        STAGES[G.stage].start(true);
    }

    /* --- Parsing --------------------------------------------------------- */

    function norm(s) {
        return s.toLowerCase().replace(/[’‘`]/g, '\'').replace(/[.,!;:"?()]+/g, ' ').replace(/\s+/g, ' ').trim();
    }
    function bare(s) {
        return s.replace(/\b(the|a|an|some|my|this|that)\b/g, ' ').replace(/\s+/g, ' ').trim();
    }

    var DIRS = {
        n: [0, 1], north: [0, 1], s: [0, -1], south: [0, -1], e: [1, 0], east: [1, 0], w: [-1, 0], west: [-1, 0],
        ne: [1, 1], northeast: [1, 1], nw: [-1, 1], northwest: [-1, 1], se: [1, -1], southeast: [1, -1], sw: [-1, -1], southwest: [-1, -1]
    };
    var DIR_ORDER = [[0, 1, 'north'], [1, 1, 'northeast'], [1, 0, 'east'], [1, -1, 'southeast'],
                     [0, -1, 'south'], [-1, -1, 'southwest'], [-1, 0, 'west'], [-1, 1, 'northwest']];

    function dirOf(c) {
        c = c.replace(/^(go|walk|run|head|move|travel|step|wander|turn)\s+/, '')
             .replace(/^(to|towards?)\s+/, '').replace(/^the\s+/, '')
             .replace(/\b(north|south)[\s-]+(east|west)\b/, '$1$2');
        return DIRS[c] || null;
    }

    function listDirs(names) {
        if (names.length === 1) return names[0];
        return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
    }

    // Find a thing by name among [{n: [...]}, ...].
    function findThing(things, arg) {
        arg = bare(arg);
        if (!arg) return null;
        var i, j;
        for (i = 0; i < things.length; i++) if (things[i].n.indexOf(arg) >= 0) return things[i];
        for (i = 0; i < things.length; i++) {
            for (j = 0; j < things[i].n.length; j++) {
                var name = things[i].n[j];
                if (arg.indexOf(name) >= 0 || (arg.length >= 3 && name.indexOf(arg) >= 0)) return things[i];
            }
        }
        return null;
    }

    var RE_EXAMINE = /^(?:x|examine|inspect|look at|look in|look into|look|read|check|l|study|search)\s+(.+)$/;
    var RE_GET = /^(?:get|take|grab|pick up|pick|collect|steal)\s+(.+?)(?:\s+up)?$/;

    function inventory() {
        if (!G.inv.length) say('You aren\'t carrying anything.');
        else say('You are carrying: ' + G.inv.join(', ') + '.');
    }

    function help() {
        var c = CARDS[G.stage];
        if (!c || !c.cmds) { say('Just type what you want to do.'); return; }
        out('Some commands you may need: ' + c.cmds.map(function (r) {
            return '<code>' + esc(r[0]) + '</code> ' + esc(r[1]);
        }).join('; ') + '. For all commands, see <a href="' + HOWTO + '">How to play</a>.');
    }

    var FALLBACKS = ['That doesn\'t seem to do anything here.', 'You\'re not sure how to do that.', 'Nothing happens.',
                     'You think about it, and decide not to.'];
    function fallback() {
        G.fallbacks++;
        say(G.fallbacks === 2 ? 'That doesn\'t seem to do anything here. (Type `help` for some common commands.)' : pick(FALLBACKS));
    }

    // Commands that work in every text stage. Returns true if handled.
    function common(c) {
        if (/^(i|inv|inventory|check inventory|check pockets|pockets)$/.test(c)) { inventory(); return true; }
        if (/^(help|commands|h|hint|hints)$/.test(c)) { help(); return true; }
        if (/^(z|wait|rest|sleep)$/.test(c)) { say('Time passes.'); return true; }
        if (c === 'xyzzy' || c === 'plugh') { say('Nothing happens.'); return true; }
        if (/^(jump|dance|sing|whistle|hum)$/.test(c)) { say(pick(['You do a little of that. Nobody minds.', 'You feel slightly better.'])); return true; }
        if (/^(save|load)$/.test(c)) { say('Your stage is saved automatically. If you reload, you\'ll be back at the start of this stage.'); return true; }
        return false;
    }

    /* --- Input ----------------------------------------------------------- */

    function echo(raw) {
        var label = promptEl.textContent;
        out((label ? esc(label) + ' ' : '') + esc(raw), 'cms-cmd');
    }

    function handle(raw) {
        if (G.mode === 'title') { beginStage(); return; }
        if (G.mode === 'pause') {
            var f = G.pending; G.pending = null; G.mode = 'text';
            f();
            return;
        }
        if (G.mode === 'dance') return;
        raw = raw.trim();
        if (!raw) return;
        var c = norm(raw);

        if (G.mode === 'end') {
            if (c === 'restart') { store.save({ stage: 0 }); enterStage(0); }
            return;
        }

        echo(raw);
        if (G.confirmRestart) {
            G.confirmRestart = false;
            if (c === 'restart' || c === 'yes' || c === 'y') { enterStage(0); return; }
            say('All right, carrying on.');
        }
        if (c === 'restart' && G.stage > 0) {
            G.confirmRestart = true;
            say('Start over from the very beginning? Type `restart` again to confirm.');
            return;
        }
        if (c === 'restart') { enterStage(0); return; }
        STAGES[G.stage].input(c, raw);
    }

    form.addEventListener('submit', function (e) {
        e.preventDefault();
        var raw = input.value;
        input.value = '';
        handle(raw);
    });

    canvas.addEventListener('click', function () {
        if (G.mode === 'title') beginStage();
        else if (G.mode === 'dance') root.focus({ preventScroll: true });
    });

    /* ===================================================================== */
    /* Stage 0: after dinner (no title card)                                  */
    /* ===================================================================== */

    var RE_NEXT = /\b(next|another|following|new)\s+(level|stage|round|chapter|scene|part|world)\b|\blevel\s*up\b|\b(skip|advance)\b.*\b(level|stage)\b/;

    function otto(t) {
        function has(w) { return t.indexOf(w) >= 0; }
        if (has('how') && (has('you') || has('doing') || has('going'))) return 'I\'m doing good.';
        if (/\b(hi|hello|hey|yo|sup)\b/.test(t)) return 'Hello!';
        if (has('name')) return 'My name is OTTO.';
        if (has('who are you') || has('what are you')) return 'I am a program.';
        if (has('thank')) return 'You are welcome.';
        if (/\b(good|fine|great|well|ok|okay)\b/.test(t)) return 'Good!';
        if (/\b(bad|tired|sad|awful|meh)\b/.test(t)) return 'Sorry. Sleep is good.';
        if (has('dance') || has('dancing')) return 'I do not have legs.';
        if (has('eat') || has('food') || has('dinner') || has('hungry')) return 'I eat electricity.';
        if (has('help')) return 'I cannot help. I am only a few lines long.';
        if (has('bye')) return 'Bye.';
        if (t.indexOf('?') >= 0 || /^(why|what|where|when|who|is|are|do|does|can)\b/.test(t)) return 'I don\'t know.';
        return 'Oh yeah.';
    }

    var STAGES = [];

    STAGES[0] = {
        start: function () {
            G.st = { chats: 0 };
            textMode('You typed:');
            sayAll(W.intro);
            screenSays('"Hey, my name is OTTO, how are you doing?"');
        },
        input: function (c, raw) {
            var t = raw.trim().toLowerCase(), m;
            if (/^ls(\s+-[a-z]+)*(\s+\.?\/?)?$/.test(t)) { screenSays('src.c  src'); return; }
            if ((m = t.match(/^cat\s+(\S+)$/))) {
                var f = m[1].replace(/^\.\//, '');
                if (f === 'src.c') pre(W.src, 'cms-pre cms-code');
                else if (f === 'src') screenSays('ELF>@@@8 @@@ ��� __libc_start_main � GLIBC_2.34 strstr fgets printf ' +
                    'next_stage reply ��H��H�� ...');
                else screenSays('cat: ' + m[1] + ': No such file or directory');
                return;
            }
            if (/^cat$/.test(t)) { screenSays('cat: waiting for input. (Nothing happens.)'); return; }
            if (/^\.\/src\b/.test(t)) { screenSays('OTTO is already running.'); return; }
            if (RE_NEXT.test(t)) {
                screenSays('next_stage();');
                say('The face on the screen goes perfectly still. The street seems to fold in on itself, like a page being turned, and the ground comes up gently to meet you.');
                pause(function () { enterStage(1); });
                return;
            }
            screenSays('"' + otto(t) + '"');
            G.st.chats++;
            if (G.st.chats >= CHAT_TURNS) {
                say('You feel a little bit dizzy, so you lay down on the ground.');
                say('The brick is cool against your cheek. The last thing you see is the green face on the screen, blinking slowly, as if it were waiting for you to type something else.');
                pause(function () { enterStage(1); });
            }
        }
    };

    /* ===================================================================== */
    /* Stage 1: The Street                                                    */
    /* ===================================================================== */

    function key(x, y) { return x + ',' + y; }
    function inCity(x, y) { return x >= -2 && x <= 2 && y >= -3 && y <= 0; }
    function edgeIn(list, a, b) { return list.indexOf(a + '|' + b) >= 0 || list.indexOf(b + '|' + a) >= 0; }

    function cityRoad(x, y, dx, dy) {
        var nx = x + dx, ny = y + dy, a = key(x, y), b = key(nx, ny);
        // The road north: (0,0) - (0,1) - (0,2) - (0,3).
        if (x === 0 && (y >= 1 || (y === 0 && dy === 1 && dx === 0))) return dx === 0 && (dy === 1 || y >= 1);
        if (!inCity(nx, ny)) return false;
        if (dx !== 0 && dy !== 0) return edgeIn(W.cityDiagonal, a, b);
        return !edgeIn(W.cityNoRoad, a, b);
    }

    function cityExits(x, y) {
        return DIR_ORDER.filter(function (d) { return cityRoad(x, y, d[0], d[1]); }).map(function (d) { return d[2]; });
    }

    function cityDescribe() {
        var p = G.st.pos, x = p[0], y = p[1];
        if (y >= 1) { say(W.north[key(x, y)]); return; }
        var place = W.city[key(x, y)];
        heading(place.name);
        say(place.desc);
        var items = place.things.filter(function (t) { return t.item && !G.st.taken[t.item]; });
        if (items.length) say('You notice ' + items.map(function (t) { return 'a ' + t.item; }).join(' and ') + '.');
        var ex = cityExits(x, y);
        say((ex.length === 1 ? 'A road leads ' : 'Roads lead ') + listDirs(ex) + '.', 'cms-exits');
    }

    STAGES[1] = {
        start: function (retry) {
            G.st = { pos: [0, 0], taken: {}, n: 0, hint: 0 };
            textMode();
            say(retry ? 'You\'re back at the intersection.' :
                'You open your eyes. You\'re standing in the middle of a road at night, in a city you don\'t recognize. You don\'t remember getting up.');
            cityDescribe();
            say('It\'s dark in the sky. A voice from somewhere above says: "Remember, if you get lost, you can type `xyzzy` to go back here."');
        },
        input: function (c) {
            var st = G.st, n = ++st.n;
            this.act(c);
            if (G.mode !== 'text' || G.stage !== 1) return;
            if (n % 40 === 0) {
                hint('Somewhere above the streetlights, the voice again: "If you get lost, type `xyzzy` to come back to where you started."');
            } else if (n >= 60 && (n - 60) % 40 === 0) {
                var k = Math.min((n - 60) / 40, W.cityHints.length - 1);
                hint(W.cityHints[k]);
            }
        },
        act: function (c) {
            var st = G.st, p = st.pos, d, m, place = inCity(p[0], p[1]) ? W.city[key(p[0], p[1])] : null, thing;
            if (c === 'xyzzy') {
                st.pos = [0, 0];
                say('The street folds up like a map and unfolds again. You\'re back where you started.');
                cityDescribe();
                return;
            }
            if ((d = dirOf(c))) {
                if (!cityRoad(p[0], p[1], d[0], d[1])) {
                    say(p[1] >= 1 ? 'The grass is too thick. The path only goes north and south.' : 'There\'s no road that way.');
                    return;
                }
                st.pos = [p[0] + d[0], p[1] + d[1]];
                if (st.pos[1] === 3) {
                    sayAll(W.door);
                    pause(function () { enterStage(2); });
                    return;
                }
                cityDescribe();
                return;
            }
            if (/^(l|look|look around)$/.test(c)) { cityDescribe(); return; }
            if (common(c)) return;
            if ((m = c.match(RE_EXAMINE))) {
                if (/^(around|road|street|path|grass|plants)$/.test(bare(m[1])) && !place) { say('Plants and grass, and the path going north and south.'); return; }
                if (place && (thing = findThing(place.things, m[1])) && !(thing.item && st.taken[thing.item])) say(thing.d);
                else say('You don\'t see that here.');
                return;
            }
            if ((m = c.match(RE_GET))) {
                if (place && (thing = findThing(place.things, m[1])) && !(thing.item && st.taken[thing.item])) {
                    if (thing.item) {
                        st.taken[thing.item] = true;
                        addItem(thing.item);
                        say('Taken: ' + thing.item + '.');
                    } else say(pick(['You can\'t take that.', 'That\'s staying where it is.', 'It\'s not yours to take.']));
                } else say('You don\'t see that here.');
                return;
            }
            if (/^(drop|throw|leave)\b/.test(c)) { say('You decide to hang on to it.'); return; }
            if (/^(enter|go in|go inside|open)\b/.test(c)) { say(place ? 'You try the door. It\'s locked, or it\'s closed, or it\'s just not for you tonight.' : 'There\'s nothing to go into.'); return; }
            if (/^(talk|ask|say|shout|yell|call)\b/.test(c)) { say('Nobody answers. The city hums to itself.'); return; }
            fallback();
        }
    };

    /* ===================================================================== */
    /* Stage 2: The Market at Noon                                            */
    /* ===================================================================== */

    function marketDescribe() {
        var p = G.st.pos, k = key(p[0], p[1]), shop = W.shops[k];
        if (p[0] === 0 && p[1] === 0) {
            heading('The fountain');
            say('A round stone fountain in the middle of the square, with water spilling from four bronze fish.');
            say(W.marketLook);
        } else if (shop) {
            heading(shop.name);
            say(shop.front);
        } else {
            heading('The square');
            say(W.streets[((p[0] + 2) * 5 + (p[1] + 2)) % W.streets.length]);
        }
    }

    // NIM ------------------------------------------------------------------

    function xorAll(a) { return a.reduce(function (x, v) { return x ^ v; }, 0); }

    var NIM = {
        rules: 'Five piles of coins. We take turns, and you go first. On your turn, take as many coins as you like from one pile, at least one. Whoever takes the last coin wins. Say, for example, `take 3 from pile 2`.',
        make: function () {
            var p;
            do { p = [0, 0, 0, 0, 0].map(function () { return 1 + rand(7); }); } while (xorAll(p) === 0);
            return { piles: p };
        },
        show: function (g) {
            pre(g.piles.map(function (v, i) {
                return 'Pile ' + (i + 1) + '  ' + (v ? new Array(v + 1).join('● ') : '-').trim() + (v ? '  (' + v + ')' : '');
            }).join('\n'), 'cms-pre cms-board');
        },
        move: function (g, c) {
            var m = c.match(/^(?:take|remove|grab|get|pick|i take)?\s*(all|\d+)\s*(?:coins?)?\s*(?:from|off|of|in|on)?\s*(?:pile|p)?\s*#?\s*(\d+)$/);
            if (!m) return { bad: 'The numismatist peers at you. "Say it like this: `take 3 from pile 2`."' };
            var pile = +m[2] - 1;
            if (pile < 0 || pile > 4) return { bad: '"There are only five piles, numbered 1 to 5."' };
            var have = g.piles[pile], n = m[1] === 'all' ? have : +m[1];
            if (!have) return { bad: '"That pile is empty."' };
            if (n < 1 || n > have) return { bad: '"You can take between 1 and ' + have + ' from that pile."' };
            g.piles[pile] -= n;
            say('You take ' + n + ' coin' + (n > 1 ? 's' : '') + ' from pile ' + (pile + 1) + '.');
            if (xorAll(g.piles) === 0 && g.piles.every(function (v) { return v === 0; })) return { win: true };
            // Owner's turn.
            var x = xorAll(g.piles), i, take = 0, from = -1;
            if (x && Math.random() > SHOP_SLIP) {
                for (i = 0; i < 5; i++) if ((g.piles[i] ^ x) < g.piles[i]) { from = i; take = g.piles[i] - (g.piles[i] ^ x); break; }
            }
            if (from < 0) {
                var live = [];
                g.piles.forEach(function (v, j) { if (v) live.push(j); });
                from = pick(live);
                take = 1 + rand(Math.min(g.piles[from], 3));
            }
            g.piles[from] -= take;
            say('The numismatist slides ' + take + ' coin' + (take > 1 ? 's' : '') + ' off pile ' + (from + 1) + '.');
            if (g.piles.every(function (v) { return v === 0; })) return { lose: true };
            return {};
        },
        win: 'The numismatist looks at the empty velvet for a long moment, then laughs. "Well played. Nobody beats me twice." They take the dance shoes off the hook and hand them to you.',
        lose: 'The numismatist takes the last coin and pockets it. "The last coin is always mine," they say, not unkindly. The shop seems to tilt, and the ticking grows very loud.'
    };

    // Chomp ----------------------------------------------------------------

    var COLS = 'abcdef';
    function chompBite(h, c, r) {
        var g = h.slice();
        for (var j = c; j < g.length; j++) g[j] = Math.min(g[j], r - 1);
        return g;
    }
    function chompMoves(h) {
        var mv = [];
        for (var c = 0; c < h.length; c++) for (var r = 1; r <= h[c]; r++) if (c || r > 1) mv.push([c, r]);
        return mv;
    }
    var chompMemo = {};
    // True if the player to move can win. Only the poisoned square left: they can't.
    function chompWins(h) {
        var k = h.join(',');
        if (k in chompMemo) return chompMemo[k];
        var mv = chompMoves(h), res = false;
        for (var i = 0; i < mv.length && !res; i++) if (!chompWins(chompBite(h, mv[i][0], mv[i][1]))) res = true;
        chompMemo[k] = res;
        return res;
    }

    var CHOMP = {
        rules: 'A bar of chocolate, one square for every cell on the grid. We take turns biting, and you go first. When you bite a square, you also take every square above it and to the right of it. The bottom-left square, a1, is 100% cacao and unbearably bitter: whoever has to eat it loses. Say, for example, `bite c2`.',
        make: function () {
            var n = 4 + rand(2), h = [];
            for (var i = 0; i < n; i++) h.push(n);
            return { h: h, n: n };
        },
        show: function (g) {
            var rows = [];
            for (var r = g.n; r >= 1; r--) {
                var line = r + '  ';
                for (var c = 0; c < g.n; c++) line += (g.h[c] >= r ? (c === 0 && r === 1 ? '✕' : '■') : '·') + ' ';
                rows.push(line.trimEnd());
            }
            rows.push('   ' + COLS.slice(0, g.n).split('').join(' '));
            pre(rows.join('\n'), 'cms-pre cms-board');
        },
        move: function (g, c) {
            var m = c.match(/^(?:bite|eat|chomp|take|break|break off|i bite)?\s*(?:square\s*)?([a-f])\s*([1-6])$/);
            if (!m) return { bad: 'The chocolatier taps the board. "Name a square, like `bite c2`."' };
            var col = COLS.indexOf(m[1]), row = +m[2];
            if (col >= g.n || row > g.n) return { bad: '"That square isn\'t on the bar."' };
            if (g.h[col] < row) return { bad: '"That square has already been eaten."' };
            if (col === 0 && row === 1) {
                say('You bite the bitter square. Your whole face folds up.');
                return { lose: true };
            }
            g.h = chompBite(g.h, col, row);
            say('You bite ' + m[1] + row + '.');
            var mv = chompMoves(g.h);
            if (!mv.length) {
                say('Only the bitter square is left. The chocolatier sighs, and eats it with great dignity.');
                return { win: true };
            }
            var choice = null;
            if (Math.random() > SHOP_SLIP) {
                for (var i = 0; i < mv.length; i++) if (!chompWins(chompBite(g.h, mv[i][0], mv[i][1]))) { choice = mv[i]; break; }
            }
            if (!choice) choice = pick(mv);
            g.h = chompBite(g.h, choice[0], choice[1]);
            say('The chocolatier bites ' + COLS[choice[0]] + choice[1] + '.');
            if (!chompMoves(g.h).length) {
                say('Only the bitter square is left, and it\'s your turn.');
                return { lose: true };
            }
            return {};
        },
        win: '"Beautifully played," the chocolatier says, still grimacing. They take the dance shoes down from the shelf and hand them to you with a truffle on top.',
        lose: 'The bitterness spreads from your tongue to everything. The shop\'s gleaming surfaces go dim, one by one.'
    };

    // Mastermind -----------------------------------------------------------

    var MM_COLORS = { r: 'red', o: 'orange', y: 'yellow', g: 'green', b: 'blue', p: 'purple' };

    var MASTERMIND = {
        rules: 'I\'m thinking of four laces in a row, each one red, orange, yellow, green, blue or purple. Colors can repeat. Guess the row, and I\'ll tell you how many laces are the right color in the right place, and how many more are a right color in the wrong place. You have ' + MM_GUESSES + ' guesses. Say, for example, `guess red blue blue yellow`, or just `RBBY`.',
        make: function () {
            var k = 'roygbp', code = '';
            for (var i = 0; i < 4; i++) code += k[rand(6)];
            return { code: code, tries: [] };
        },
        show: function (g) {
            if (!g.tries.length) { say('No guesses yet. ' + MM_GUESSES + ' to go.'); return; }
            pre(g.tries.map(function (t, i) {
                return (i + 1) + '.  ' + t.g.toUpperCase().split('').join(' ') + '   ' + t.exact + ' right place, ' + t.near + ' wrong place';
            }).join('\n'), 'cms-pre cms-board');
        },
        move: function (g, c) {
            var s = c.replace(/^(guess|try|i guess|is it)\s*/, ''), letters = '';
            var words = s.split(/[\s,-]+/).filter(Boolean);
            if (words.length === 4 && words.every(function (w) { return w.length > 1; })) {
                words.forEach(function (w) {
                    for (var k in MM_COLORS) if (MM_COLORS[k] === w || (w === 'violet' && k === 'p')) letters += k;
                });
            } else letters = s.replace(/[\s,-]+/g, '');
            if (!/^[roygbp]{4}$/.test(letters)) return { bad: 'The lacemaker shakes their head. "Four colors, from red, orange, yellow, green, blue and purple. Like `guess red blue blue yellow` or `RBBY`."' };
            var exact = 0, near = 0, a = {}, b = {}, i;
            for (i = 0; i < 4; i++) {
                if (letters[i] === g.code[i]) exact++;
                else { a[letters[i]] = (a[letters[i]] || 0) + 1; b[g.code[i]] = (b[g.code[i]] || 0) + 1; }
            }
            for (var col in a) near += Math.min(a[col], b[col] || 0);
            g.tries.push({ g: letters, exact: exact, near: near });
            say(letters.split('').map(function (l) { return MM_COLORS[l]; }).join(', ') + ': ' +
                exact + ' in the right place, ' + near + ' the right color in the wrong place.');
            if (exact === 4) return { win: true };
            if (g.tries.length >= MM_GUESSES) {
                say('That was your last guess. The row was ' + g.code.split('').map(function (l) { return MM_COLORS[l]; }).join(', ') + '.');
                return { lose: true };
            }
            say((MM_GUESSES - g.tries.length) + ' guess' + (MM_GUESSES - g.tries.length > 1 ? 'es' : '') + ' left.');
            return {};
        },
        win: 'The lacemaker smiles for the first time. They thread exactly those four laces into the dance shoes, two in each, and hand them over.',
        lose: 'The lacemaker goes back to the loom. The ribbons in the doorway begin to ripple, faster and faster, until the shop is nothing but color.'
    };

    var GAMES = { nim: NIM, chomp: CHOMP, mastermind: MASTERMIND };

    STAGES[2] = {
        start: function (retry) {
            G.st = { pos: [0, 0], shop: null, game: null };
            textMode();
            if (retry) {
                say('You blink. You\'re back by the fountain in the noon sun. The memory of dance shoes is still there, as stubborn as ever.');
            } else sayAll(W.marketStart);
            marketDescribe();
        },
        input: function (c) {
            var st = G.st, d, p = st.pos, shop = W.shops[key(p[0], p[1])];
            if (st.game) { this.inShop(c); return; }
            if ((d = dirOf(c))) {
                var nx = p[0] + d[0], ny = p[1] + d[1];
                if (Math.abs(nx) > 2 || Math.abs(ny) > 2) { say(W.marketEdge); return; }
                st.pos = [nx, ny];
                marketDescribe();
                return;
            }
            if (/^(l|look|look around)$/.test(c)) { marketDescribe(); return; }
            if (/^(enter|go in|go inside|go into|walk in|step in|open door|open the door|knock|visit|shop|enter shop|enter store)\b/.test(c)) {
                if (!shop) { say('There\'s no shop to go into here.'); return; }
                if (shop.closed) { say('The door is locked. ' + shop.name + ' is closed.'); return; }
                st.shop = shop;
                st.game = GAMES[shop.game].make();
                heading('Inside ' + shop.name);
                say(shop.inside);
                say('"Ah, a customer," says ' + shop.owner + '. "Those shoes? They\'re not for sale. They\'re for winning. ' + GAMES[shop.game].rules + '"');
                say('"Win, and the shoes are yours. Lose, and... well. You\'ll see."');
                GAMES[shop.game].show(st.game);
                return;
            }
            if (/^(leave|exit|go out)$/.test(c)) { say('You\'re already outside.'); return; }
            if (common(c)) return;
            if (/^(buy|ask for|ask about)\b/.test(c)) { say('There\'s nobody to buy from out here. Maybe in one of the shops.'); return; }
            if (c.match(RE_EXAMINE)) {
                if (/fountain|fish|water/.test(c)) say('The bronze fish look very pleased with themselves. A few coins glint at the bottom.');
                else if (shop && /shop|window|sign|door|front/.test(c)) say(shop.front);
                else say('Nothing you need to look at more closely.');
                return;
            }
            if (c.match(RE_GET)) { say('You leave it where it is.'); return; }
            fallback();
        },
        inShop: function (c) {
            var st = G.st, game = GAMES[st.shop.game];
            if (/^(leave|exit|go out|out|walk out|quit|give up|forfeit)$/.test(c) || dirOf(c)) {
                say('You step back out into the sunshine. Behind you, ' + st.shop.owner + ' resets the game for the next customer.');
                st.shop = null; st.game = null;
                return;
            }
            if (/^(l|look|board|show|status|look at board)$/.test(c)) { game.show(st.game); return; }
            if (/^(help|rules|how|explain|talk|talk to .*|ask .*)$/.test(c)) { say('"' + game.rules + '" (Or `leave`, if you\'d rather not.)'); return; }
            if (/^(i|inv|inventory)$/.test(c)) { inventory(); return; }
            var r = game.move(st.game, c);
            if (r.bad) { say(r.bad); return; }
            if (r.win) {
                say(game.win);
                addItem('dance shoes');
                say('You have a pair of dance shoes. They fit perfectly, which is somehow not a surprise.');
                st.game = null;
                pause(function () { enterStage(3); });
                return;
            }
            if (r.lose) {
                say(game.lose);
                pause(retryStage, '(You lost. Press Enter to go back to the fountain.)');
                return;
            }
            game.show(st.game);
        }
    };

    /* ===================================================================== */
    /* Stage 3: The Hotel                                                     */
    /* ===================================================================== */

    var HOTEL = {
        '0,0': { name: 'In front of the hotel', desc: 'A quiet street in the evening. The hotel takes up the whole block: pale stone, brass lamps, and a neon sign that reads THE GRAND ∞, lighting up one letter at a time. Its entrance is to the east.' },
        '1,0': { name: 'The front door', desc: 'Tall glass doors with brass handles, under a striped awning. A doorman\'s stand with no doorman. The street is to the west.' },
        '2,0': { name: 'The lobby', desc: 'A lobby with marble floors and a long front desk. Behind the desk, a wall of key hooks goes on and on to the east, along with a corridor of guest rooms: one floor, and more rooms than you could ever walk past. Another corridor runs north. The front door is to the west.' },
        '2,1': { name: 'The north corridor', desc: 'A long corridor with a red carpet. The doors on either side are numbered, and the numbers get longer the further you go, until they wrap around the door frames. The corridor goes on to the north.' },
        '2,2': { name: 'Further along the corridor', desc: 'The corridor keeps going north. You can hear music now, faint and warm, coming from somewhere ahead.' },
        '2,3': { name: 'The end of the corridor', desc: 'The corridor ends at a pair of huge double doors, carved with dancing figures. Next to them, on the wall, is a black keycard reader with a small red light.' }
    };

    function hotelExits(x, y) {
        var st = G.st, ex = [];
        if (x === 0) ex.push('east');
        if (x === 1) { ex.push('west'); if (st.doorOpen) ex.push('east'); }
        if (x === 2 && y === 0) { ex.push('west'); ex.push('north'); }
        if (x === 2 && y > 0) { if (y < 3) ex.push('north'); ex.push('south'); }
        return ex;
    }

    function hotelDescribe() {
        var st = G.st, p = st.pos, h = HOTEL[key(p[0], p[1])];
        heading(h.name);
        say(h.desc);
        if (p[0] === 1) say(st.doorOpen ? 'The door stands open.' : 'The door is closed.');
        if (p[0] === 2 && p[1] === 3 && st.bigOpen) doorsDescribe();
        var ex = hotelExits(p[0], p[1]);
        say('You can go ' + listDirs(ex) + '.', 'cms-exits');
    }

    function doorsDescribe() {
        say('Past the big doors is a small round room with two plain doors in it, one on the left and one on the right. A person stands beside each: the one on the left in a dark red jacket, the one on the right in a gray one. Neither moves.');
        say('A brass plaque between them reads: ONE OF US ALWAYS TELLS THE TRUTH. ONE OF US ALWAYS LIES. ONE DOOR LEADS TO THE BALLROOM; THE OTHER, TO THE ABYSS. YOU MAY ASK ONE QUESTION, OF ONE OF US.');
        if (G.st.asked) say('You\'ve asked your one question.');
    }

    function makeGroups() {
        var cnt = [], unc = [];
        W.groups.forEach(function (g) { (g.c ? cnt : unc).push(g); });
        shuffle(cnt); shuffle(unc);
        var list = [cnt[0], cnt[1], unc[0], unc[1], Math.random() < 0.5 ? cnt[2] : unc[2]];
        return shuffle(list).map(function (g) {
            var k = g.k ? g.k[0] + rand(g.k[1] - g.k[0] + 1) : 0;
            return { c: g.c, t: g.t.replace(/\{k\}/g, k), room: g.room ? g.room.replace(/\{k\}/g, k) : '' };
        });
    }

    function nextGroup() {
        var st = G.st;
        st.group = st.groups[st.done];
        say(st.done ? 'The front doors swing open again.' : 'The front doors swing open. Here come the first guests.');
        say(st.group.t, 'cms-group');
    }

    function hotelFail(text) {
        say(text);
        say('The manager comes running from the staff door. The lobby lights flicker, and the marble floor drops away like a trapdoor.');
        pause(retryStage, '(Press Enter to go back to the street in front of the hotel.)');
    }

    // The one question. Returns null if it isn't a question about the doors or the guards.
    function guardAnswer(raw, speaker) {
        var st = G.st, other = speaker === 'left' ? 'right' : 'left';
        var flipSide = function (s) { return s === 'left' ? 'right' : 'left'; };
        var q = ' ' + raw.toLowerCase().replace(/[’‘]/g, '\'').replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
        var has = function (re, s) { return re.test(s || q); };

        var ball = has(/ (ballroom|ball|dance|dancing|social|party|safe|safety|correct|good|music|band|heaven|destination|right way) /);
        var abyss = has(/ (abyss|death|die|dies|doom|danger|dangerous|wrong|bad|fall|falls|pit|void|trap|hell|nowhere) /);

        // Doors mentioned in the question, then replace them with a token so
        // "her door" isn't read as "her" (the other guard).
        var refs = [];
        var q2 = q.replace(/ (?:the )?(left|right) (?:door|one|side|exit|path)s? | (?:the )?door on the (left|right) /g, function (m, a, b) {
            refs.push(a || b); return ' DOOR ';
        });
        q2 = q2.replace(/ (?:your|this|yours) (?:door|one) | (?:the )?door (?:behind|beside|next to|by) you | (?:the )?door you (?:guard|stand by|are guarding) /g, function () {
            refs.push(speaker); return ' DOOR ';
        });
        q2 = q2.replace(/ (?:the )?(?:other|his|her|their) door /g, function () { refs.push(other); return ' DOOR '; });
        // Guards mentioned by side.
        q2 = q2.replace(/ (?:the )?(?:guard|person|one|man|woman|guy|figure) (?:on|to) the (left|right) | (?:the )?(left|right) (?:guard|person|man|woman|guy|figure) /g, function (m, a, b) {
            return (a || b) === speaker ? ' you ' : ' OTHERG ';
        });

        var whichQ = has(/ (which|where) /, q2) || (has(/ what /, q2) && has(/ (door|way) /, q2));
        var sayVerb = has(/ (say|says|said|answer|answers|tell|tells|point|points|reply|respond|claim|claims|indicate|recommend|suggest) /, q2);
        var otherNest = sayVerb && has(/ (other|another|second|colleague|partner|friend|buddy|he|she|him|her|they|them|OTHERG) /, q2);
        var selfNest = has(/ (ask|asked|asking) you /, q2) || (!otherNest && has(/ would you (say|answer|reply|tell|point|respond|claim) /, q2));
        var identity = !ball && !abyss && !refs.length && has(/ (liar|lie|lies|lying|truth|truthful|honest|knight|knave|trustworthy) /);

        var lies = 0;
        if (identity) {
            var subj = has(/ are you /) ? speaker : has(/ (other|OTHERG|he|she|they|him|her|them|colleague|partner) /, q2) ? other : speaker;
            var neg = has(/ (liar|lie|lies|lying|knave) /);
            var base = neg ? subj === st.liar : subj !== st.liar;
            lies = (speaker === st.liar ? 1 : 0) + (selfNest && speaker === st.liar ? 1 : 0);
            return { yn: lies % 2 ? !base : base };
        }
        if (!ball && !abyss) {
            if ((whichQ || refs.length) && has(/ (should|go|take|choose|pick|enter|open|use) /)) ball = true;
            else return null;
        }
        if (!whichQ && !refs.length) {
            if (has(/ (should|go|take|choose|pick|enter|lead|leads|open) /)) whichQ = true;
            else return null;
        }
        var target = abyss && !ball ? 'abyss' : 'ball';
        var targetDoor = target === 'ball' ? st.ballDoor : flipSide(st.ballDoor);
        lies = (speaker === st.liar ? 1 : 0) + (otherNest && other === st.liar ? 1 : 0) + (selfNest && speaker === st.liar ? 1 : 0);
        if (whichQ) return { door: lies % 2 ? flipSide(targetDoor) : targetDoor };
        var truth = refs[0] === targetDoor;
        return { yn: lies % 2 ? !truth : truth };
    }

    STAGES[3] = {
        start: function (retry) {
            G.st = { pos: [0, 0], doorOpen: false, phase: 'outside', done: 0, groups: makeGroups(), bigOpen: false, asked: false,
                     liar: Math.random() < 0.5 ? 'left' : 'right', ballDoor: Math.random() < 0.5 ? 'left' : 'right' };
            G.inv = ['dance shoes'];
            textMode();
            if (retry) say('You\'re standing on the street in front of the hotel again, with your dance shoes in your bag. Your heart is still pounding.');
            else {
                say('The white fades, slowly, into evening light.');
                say('You have a memory now, partly clear: you are going to a dance social tonight. It\'s somewhere in here. Your new dance shoes are in your bag.');
            }
            hotelDescribe();
        },
        input: function (c, raw) {
            var st = G.st, p = st.pos, d, m;

            if (st.phase === 'groups') { this.groups(c); return; }
            if (st.phase === 'keycard') {
                if (/^(get|take|grab|pick up|accept|collect)\s+(the\s+)?(key\s*card|card)(\s+up)?$/.test(c)) {
                    addItem('keycard');
                    st.phase = 'free';
                    say('You take the keycard. It\'s heavier than it looks, and warm.');
                    say('"The ballroom is at the north end of the corridor," the manager says again, and goes back to the desk.');
                } else say('This is probably not what you want to do.');
                return;
            }

            if ((d = dirOf(c))) {
                var nx = p[0] + d[0], ny = p[1] + d[1];
                var ok = hotelExits(p[0], p[1]).some(function (e) { return DIRS[e][0] === d[0] && DIRS[e][1] === d[1]; });
                if (!ok) {
                    if (p[0] === 1 && d[0] === 1 && !st.doorOpen) say('The door is closed.');
                    else if (p[0] === 2 && p[1] === 0 && d[0] === 1) say('The corridor of rooms goes east forever. You decide not to find out how far.');
                    else if (p[0] === 2 && p[1] === 3 && d[1] === 1) say(st.bigOpen ? 'There are two doors ahead. You\'ll have to pick one.' : 'The big doors are closed.');
                    else say('You can\'t go that way.');
                    return;
                }
                if (p[0] === 2 && p[1] === 0 && d[1] === 1 && !hasItem('keycard')) {
                    say('A velvet rope hangs across the north corridor. A little sign on it says: BALLROOM GUESTS ONLY. KEYCARD REQUIRED.');
                    return;
                }
                st.pos = [nx, ny];
                hotelDescribe();
                if (nx === 2 && ny === 0 && st.phase === 'outside') this.manager();
                return;
            }
            if (/^(l|look|look around)$/.test(c)) { hotelDescribe(); return; }

            if (/^(open|push|pull)\b/.test(c) && /door/.test(c) && p[0] === 1) {
                if (st.doorOpen) say('It\'s already open.');
                else { st.doorOpen = true; say('You pull the brass handle. The glass door swings open, and warm air from the lobby spills out.'); }
                return;
            }
            if (/^(open|push|pull)\b/.test(c) && /door/.test(c) && p[0] === 2 && p[1] === 3 && !st.bigOpen && !/left|right/.test(c)) {
                say('The big doors won\'t budge. The red light on the reader blinks at you.');
                return;
            }

            // The keycard reader.
            if (p[0] === 2 && p[1] === 3 && !st.bigOpen && hasItem('keycard') &&
                (/^(use|tap|scan|swipe|insert|show|hold|wave|present)\b.*\b(key\s*card|card)\b/.test(c) ||
                 /^(put|place|press|touch)\b.*\b(key\s*card|card)\b.*\b(reader|detector|scanner|sensor|wall|light)\b/.test(c))) {
                st.bigOpen = true;
                say('You hold the keycard to the reader. The red light turns green, something heavy clicks inside the wall, and the big doors swing slowly inward.');
                doorsDescribe();
                return;
            }

            if (p[0] === 2 && p[1] === 3 && st.bigOpen) {
                if ((m = raw.match(/^\s*ask\s+(.*)$/i))) { this.ask(m[1]); return; }
                var side = null;
                if ((m = c.match(/^(?:open|enter|go through|walk through|step through|go into|go in|take|choose|pick|use|go to|go|walk|i choose|i pick)?\s*(?:the\s+)?(left|right)(?:\s+(?:door|one))?$/))) side = m[1];
                if (side) { this.choose(side); return; }
            }
            if (/^ask\b/.test(c)) { say('There\'s nobody here to ask.'); return; }

            if (common(c)) return;
            if (/^(wear|put on)\b.*shoe/.test(c)) { say('Not yet. You\'ll put them on when you get to the dance floor.'); return; }
            if (/^(give|say)\b/.test(c)) { say('There\'s nobody here who needs that.'); return; }
            if ((m = c.match(RE_EXAMINE))) {
                if (/sign|neon/.test(c) && p[0] === 0) say('THE GRAND ∞. The ∞ buzzes faintly.');
                else if (/reader|detector|light/.test(c) && p[0] === 2 && p[1] === 3) say('A black keycard reader. Its little light is ' + (st.bigOpen ? 'green.' : 'red.'));
                else if (/plaque/.test(c) && st.bigOpen) doorsDescribe();
                else if (/shoe/.test(c)) say('Your new dance shoes, in your bag.');
                else if (/key\s*card|card/.test(c) && hasItem('keycard')) say('A white keycard with a gold ∞ on it.');
                else if (/door/.test(c)) hotelDescribe();
                else say('Nothing special.');
                return;
            }
            fallback();
        },
        manager: function () {
            var st = G.st;
            st.phase = 'groups';
            say('A manager in a pressed gray suit hurries over before you can get your bearings, a phone in one hand and a ledger in the other.');
            say('"Oh, thank goodness, someone who looks capable. Could you please help me with the guests for a little bit? I\'ll get your special keycard to the ballroom."');
            say('They press a heavy ring of room keys into your hand.');
            addItem('ring of room keys');
            say('"Every room is full. Room 1, room 2, room 3, all the way down: infinitely many rooms, infinitely many guests. And still, people keep arriving. If they can fit, `give` them room keys. If they can\'t, `say no`. Politely. Don\'t worry about who moves where; the hotel announces that by itself."');
            say('And with that, the manager disappears through a door marked STAFF.');
            nextGroup();
        },
        groups: function (c) {
            var st = G.st, g = st.group;
            var give = /^(give|hand|offer|hand out|give out)\b/.test(c);
            var no = /^(say no|no|nope|sorry|say sorry|refuse|decline|reject|deny)\b/.test(c) || /^(turn|send)\b.*\baway\b/.test(c) ||
                     /^say\b.*\b(no|sorry|full|no room|can't|cannot)\b/.test(c);
            if (give && !/key/.test(c)) { say('Give them what?'); return; }
            if (give) {
                if (!g.c) {
                    hotelFail('You start handing out keys: room 1, room 2, room 3. You go faster and faster, and it is never enough. However you line them up, someone at the back walks up and points out, very politely, that they differ from the guest in room 1 in the first place, from the guest in room 2 in the second, from the guest in room 3 in the third, and so on forever. There is no room for them. There never was. The lobby fills with people with nowhere to sleep.');
                    return;
                }
                say('You hand out keys. A calm voice comes over the speakers: "' + g.room + '"');
                say('Somewhere down the endless corridor, infinitely many doors open and close at once. Nobody complains.');
                st.done++;
            } else if (no) {
                if (g.c) {
                    hotelFail('You tell them there\'s no room. They look at each other. "There was plenty of room," one of them says, and they leave.');
                    return;
                }
                say('You shake your head. "I\'m sorry. There\'s no way to fit all of you." They nod, as if they knew all along, and head back out into the evening to look for a bigger hotel.');
                st.done++;
            } else if (/^(l|look|look around)$/.test(c)) { say(g.t, 'cms-group'); return; }
            else if (/^(i|inv|inventory|help)$/.test(c)) { if (c === 'help') help(); else inventory(); return; }
            else if (dirOf(c)) { say('You can\'t leave the desk while guests are waiting.'); return; }
            else { say('The guests are waiting for an answer.'); return; }

            if (st.done < HOTEL_GOAL) { nextGroup(); return; }
            st.phase = 'keycard';
            dropItem('ring of room keys');
            say('The staff door opens, and the manager comes back, looking very relieved. They take back the ring of keys.');
            say('"You\'re a natural. Here, as promised: your keycard to the ballroom." They hold out a white keycard with a gold ∞ on it. "The ballroom is at the north end of the corridor. Now, the only thing you should do is `get keycard`."');
        },
        ask: function (rest) {
            var st = G.st, m;
            var r = rest.trim().toLowerCase();
            m = r.match(/^(?:the\s+)?(?:(left|right)(?:\s+(?:one|guard|person|guy|man|woman|figure))?|(?:guard|person|one|man|woman|guy|figure)\s+(?:on|to)\s+the\s+(left|right))\s*[,:\-]?\s*(.*)$/);
            if (!m) { say('Who do you ask: the guard on the left or the guard on the right? For example, `ask left guard` followed by your question.'); return; }
            var speaker = m[1] || m[2];
            var q = (m[3] || '').trim();
            var who = 'The guard on the ' + speaker;
            if (st.asked) { say(who + ' shakes their head. They have already answered your one question.'); return; }
            if (!q) { say('What do you ask? Type it after their name, like `ask ' + speaker + ' guard` and then your question.'); return; }
            var a = guardAnswer(q, speaker);
            if (!a) {
                say(who + ' tilts their head. "I don\'t understand the question. Ask about the doors, or about us." (That didn\'t count.)');
                return;
            }
            st.asked = true;
            if (a.door) say(who + ' thinks for a moment, then points at the ' + a.door + ' door.');
            else say(who + ' thinks for a moment, then says: "' + (a.yn ? 'Yes.' : 'No.') + '"');
            say('Then both guards fold their arms. That was your one question.');
        },
        choose: function (side) {
            var st = G.st;
            if (side !== st.ballDoor) {
                say('You open the ' + side + ' door and step through.');
                say('There is no floor. There is no anything. You fall, and keep falling, through a dark so complete it has no edges, and the music above you gets smaller and smaller until it is gone.');
                pause(retryStage, '(Press Enter to wake up on the street in front of the hotel.)');
                return;
            }
            say('You open the ' + side + ' door. Warm light, the sound of a band, the shuffle of a hundred pairs of shoes on a wooden floor.');
            say('Behind you, the two guards unfold their arms and, for the first time, nod at each other.');
            pause(function () { enterStage(4); });
        }
    };

    /* ===================================================================== */
    /* Stage 4: The Ballroom                                                  */
    /* ===================================================================== */

    var DANCES = {
        waltz: { name: 'Waltz', pattern: ['Q', 'Q', 'Q'], reps: 12,
                 intro: 'The band starts a waltz. One, two, three; one, two, three. Couples rise and fall and travel around the room, counterclockwise, like a slow river.' },
        rumba: { name: 'Rumba', pattern: ['S', '-', 'Q', 'Q'], reps: 9,
                 intro: 'The band starts a rumba: slow, quick, quick. Couples settle into their own small spots on the floor and stay there, swaying.' },
        mambo: { name: 'Mambo', pattern: ['Q', 'Q', 'S', '-'], reps: 9,
                 intro: 'The band starts a mambo: quick, quick, slow. Couples pick a spot on the floor and rock back and forth in it, sharp and bright.' }
    };

    function obj(p) { return p === 'her' ? 'her' : p === 'him' ? 'him' : 'them'; }
    function subjP(p) { return p === 'her' ? 'she' : p === 'him' ? 'he' : 'they'; }
    function verbS(p, v) { return p === 'them' ? v : v + 's'; }   // they smile / she smiles

    STAGES[4] = {
        start: function (retry) {
            G.st = { phase: 'role', shoes: false, notice: null, wait: 0, last: null };
            G.inv = ['dance shoes', 'keycard'];
            textMode();
            if (retry) say('You\'re back at the edge of the ballroom, still a little shaken. The band is between songs.');
            else {
                say('You finally made it to the social you were planning to go to.');
                say('The ballroom is all warm light and wood. Chandeliers, a band on a low stage, a polished floor ringed with chairs. Some couples are already dancing; others wait along the edge, chatting, changing shoes.');
            }
            say('Do you want to lead or follow today?');
        },
        input: function (c) {
            var st = G.st, m;
            if (st.phase === 'role') {
                if (/\blead/.test(c)) st.role = 'lead';
                else if (/\bfollow/.test(c)) st.role = 'follow';
                else { say('Lead or follow? (Type `lead` or `follow`.)'); return; }
                st.phase = 'floor';
                say(st.role === 'lead' ? 'Lead it is. You\'ll steer.' : 'Follow it is. You\'ll listen to the lead.');
                say('You find a spot by a pillar at the edge of the floor. You\'re still in your street shoes. Your dance shoes are in your bag.');
                return;
            }
            if (/^(l|look|look around)$/.test(c)) {
                say('The band, the chandeliers, the floor. Couples dance; others watch from the edge.' + (st.shoes ? ' You\'re in your dance shoes.' : ' You\'re still in your street shoes.'));
                if (st.notice) say(st.notice.name + ' is still looking your way.');
                return;
            }
            if (/^(i|inv|inventory|help|commands)$/.test(c)) { common(c); return; }
            if (/^(wear|put on|change into|change|switch)\b.*\bshoes?\b/.test(c) || /^put\b.*\bshoes?\b.*\bon$/.test(c)) {
                if (st.shoes) { say('You\'re already wearing them.'); return; }
                st.shoes = true;
                st.wait = 2;
                say('You sit on a chair, swap your street shoes for your dance shoes, and stand up. Suede soles on a wooden floor: you feel lighter already.');
                this.tick();
                return;
            }
            if ((m = c.match(/^(?:ask|invite)\s+(.*?)\s*(?:to|for)\s+(?:a\s+)?dance$/)) || /^(dance with|ask .*dance)/.test(c)) {
                if (!st.notice) {
                    say(st.shoes ? 'You look around, but nobody is looking your way just now.' : 'You look around, but nobody notices someone in street shoes.');
                    this.tick();
                    return;
                }
                var p = st.notice;
                say('You walk over and ask ' + p.name + ' to dance. ' + subjP(p.p).charAt(0).toUpperCase() + subjP(p.p).slice(1) + ' ' +
                    verbS(p.p, 'smile') + '. "I\'d love to."');
                if (st.role === 'follow') say(p.name + ' will lead. You\'ll see each step coming as a cue; follow it, or back-lead if you must.');
                else say('You\'ll lead. ' + p.name + ' will follow wherever you go.');
                var kind = pick(['waltz', 'rumba', 'mambo']);
                say(DANCES[kind].intro);
                pause(function () { startDance(kind, st.role, p); }, '(Press Enter to start dancing.)');
                return;
            }
            if (/^(z|wait)$/.test(c)) { say('You wait by the pillar and watch the floor.'); this.tick(); return; }
            if (/^(dance)$/.test(c)) { say('You need a partner first.'); this.tick(); return; }
            if (/^(talk|say|smile|wave)\b/.test(c)) { say('You smile at nobody in particular. A few people smile back on their way past.'); this.tick(); return; }
            if (common(c)) return;
            fallback();
            this.tick();
        },
        // One beat of social time.
        tick: function () {
            var st = G.st;
            if (st.notice) {
                st.notice.left--;
                if (st.notice.left <= 0) {
                    say(st.notice.name + ' gets asked by someone else, and they head onto the floor together.');
                    st.last = st.notice.name;
                    st.notice = null;
                    st.wait = 1 + rand(2);
                }
                return;
            }
            if (!st.shoes) {
                say(pick(W.passersby));
                return;
            }
            if (st.wait > 0) { st.wait--; if (st.wait > 0) { say(pick(W.passersby)); return; } }
            var choices = W.partners.filter(function (p) { return p.name !== st.last; });
            var p = pick(choices);
            st.notice = { name: p.name, p: p.p, desc: p.desc, left: NOTICE_TURNS };
            say(p.name + ', ' + p.desc + ', notices you and catches your eye.');
        }
    };

    /* --- The dance ------------------------------------------------------- */

    var D = null;

    function ringOf(x, y) { return Math.min(x, FW - 1 - x, y, FH - 1 - y); }
    // Counterclockwise on screen: left along the top, down the left side,
    // right along the bottom, up the right side.
    function ringNext(x, y) {
        var r = ringOf(x, y);
        if (y === r && x > r) return [x - 1, y];
        if (x === r && y < FH - 1 - r) return [x, y + 1];
        if (y === FH - 1 - r && x < FW - 1 - r) return [x + 1, y];
        return [x, y - 1];
    }
    function ringTiles(r) {
        var t = [[FW - 1 - r, r]], c = ringNext(FW - 1 - r, r);
        while (!(c[0] === FW - 1 - r && c[1] === r)) { t.push(c); c = ringNext(c[0], c[1]); }
        return t;
    }
    function inFloor(x, y) { return x >= 0 && x < FW && y >= 0 && y < FH; }

    function osc(hx, hy) {
        var axes = shuffle([[1, 0], [-1, 0], [0, 1], [0, -1]]);
        for (var i = 0; i < 4; i++) {
            if (inFloor(hx + axes[i][0], hy + axes[i][1])) return { kind: 'osc', x: hx, y: hy, hx: hx, hy: hy, ax: axes[i][0], ay: axes[i][1], ph: 0 };
        }
        return null;
    }

    function startDance(kind, role, partner) {
        var dn = DANCES[kind], beats = [];
        for (var r = 0; r < dn.reps; r++) beats = beats.concat(dn.pattern);
        D = { kind: kind, name: dn.name, role: role, partner: partner, beats: beats, len: dn.pattern.length,
              i: 0, lives: DANCE_LIVES, me: { x: 6, y: FH - 2 }, npcs: [], cue: null, msg: '', over: false };

        var taken = {};
        function claim(x, y) { taken[key(x, y)] = true; }
        function free(x, y, pad) {
            for (var dx = -pad; dx <= pad; dx++) for (var dy = -pad; dy <= pad; dy++) if (taken[key(x + dx, y + dy)]) return false;
            return true;
        }
        if (kind === 'waltz') {
            // Couples travel the outer three rings in lockstep. You start on ring 1,
            // with a gap of four tiles in front of and behind you.
            [[0, 5], [1, 4], [2, 3]].forEach(function (rc) {
                var tiles = ringTiles(rc[0]), n = tiles.length, start = 0, sp = Math.floor(n / rc[1]);
                if (rc[0] === 1) {
                    for (var t = 0; t < n; t++) if (tiles[t][0] === D.me.x && tiles[t][1] === D.me.y) start = t;
                    start += 4;   // tiles are in travel order: the first couple is four tiles ahead of you
                } else start = rand(n);
                for (var k = 0; k < rc[1]; k++) {
                    var p = tiles[(start + k * sp) % n];
                    D.npcs.push({ kind: 'ring', x: p[0], y: p[1] });
                }
            });
            // Two couples who don't travel, in the middle.
            [[4, 4], [8, 4]].forEach(function (h) { var o = osc(h[0], h[1]); o.ax = h[0] === 4 ? 0 : 1; o.ay = h[0] === 4 ? 1 : 0; D.npcs.push(o); });
        } else {
            D.me = { x: 6, y: 4 };
            claim(6, 4);
            var tries = 0;
            while (D.npcs.length < 9 && tries++ < 500) {
                var hx = rand(FW), hy = rand(FH);
                if (!free(hx, hy, 2)) continue;
                var o = osc(hx, hy);
                if (!o || !free(hx + o.ax, hy + o.ay, 1)) continue;
                claim(hx, hy); claim(hx + o.ax, hy + o.ay);
                o.ph = rand(2); o.x = hx + o.ph * o.ax; o.y = hy + o.ph * o.ay;
                D.npcs.push(o);
            }
        }
        chooseDrifters();
        planBeat();
        makeCue();
        G.mode = 'dance';
        G.card = null;
        root.classList.add('cms-dancing');
        form.hidden = true;
        hud.hidden = false;
        pad.hidden = false;
        showScreen('canvas');
        renderDance();
        root.focus({ preventScroll: true });
    }

    function holdNpc(n) { n.nx = n.x; n.ny = n.y; n.nph = n.ph; n.nhx = n.hx; n.nhy = n.hy; }

    function chooseDrifters() {
        var oscs = D.npcs.filter(function (n) { return n.kind === 'osc'; });
        oscs.forEach(function (n) { n.drift = null; });
        var count = D.kind === 'waltz' ? 1 : 2;
        shuffle(oscs).slice(0, count).forEach(function (n) {
            var dirs = shuffle([[1, 0], [-1, 0], [0, 1], [0, -1]]);
            for (var i = 0; i < 4; i++) {
                var hx = n.hx + dirs[i][0], hy = n.hy + dirs[i][1];
                if (inFloor(hx, hy) && inFloor(hx + n.ax, hy + n.ay)) { n.drift = dirs[i]; break; }
            }
        });
    }

    // Where every other couple intends to go this beat.
    function planBeat() {
        var b = D.beats[D.i], phraseStart = D.i % D.len === 0;
        D.npcs.forEach(function (n) {
            holdNpc(n);
            if (b === '-') return;
            if (n.kind === 'ring') { var t = ringNext(n.x, n.y); n.nx = t[0]; n.ny = t[1]; return; }
            if (phraseStart && n.drift) {
                // A drift moves the couple's spot by one tile and skips the sway.
                n.nhx = n.hx + n.drift[0]; n.nhy = n.hy + n.drift[1];
                n.nx = n.nhx + n.ph * n.ax; n.ny = n.nhy + n.ph * n.ay;
                return;
            }
            n.nph = n.ph ^ 1;
            n.nx = n.hx + n.nph * n.ax; n.ny = n.hy + n.nph * n.ay;
        });
        resolveNpcs(null);
    }

    // Couples never walk into each other: a couple whose way is blocked waits.
    function resolveNpcs(fixed) {
        var changed = true, ns = D.npcs;
        while (changed) {
            changed = false;
            for (var i = 0; i < ns.length; i++) {
                var n = ns[i];
                if (n.nx === n.x && n.ny === n.y) continue;
                var bad = fixed && n.nx === fixed.x && n.ny === fixed.y;
                for (var j = 0; j < ns.length && !bad; j++) {
                    if (j === i) continue;
                    var o = ns[j];
                    if (o.nx === n.nx && o.ny === n.ny) bad = true;
                    else if (o.x === n.nx && o.y === n.ny && o.nx === n.x && o.ny === n.y) bad = true;
                }
                if (bad) { holdNpc(n); changed = true; }
            }
        }
    }

    function blockedFor(tx, ty) {
        // Would stepping to (tx, ty) hit a wall or another couple?
        if (!inFloor(tx, ty)) return 'wall';
        for (var i = 0; i < D.npcs.length; i++) {
            var n = D.npcs[i];
            if (n.nx === tx && n.ny === ty) return 'couple';
            if (n.x === tx && n.y === ty && n.nx === D.me.x && n.ny === D.me.y) return 'couple';
        }
        return null;
    }

    var ACTS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0], place: [0, 0] };

    function makeCue() {
        D.cue = null;
        if (D.role !== 'follow') return;
        if (D.beats[D.i] === '-') { D.cue = 'wait'; return; }
        var names = ['place', 'up', 'down', 'left', 'right'];
        var safe = names.filter(function (a) {
            var d = ACTS[a], tx = D.me.x + d[0], ty = D.me.y + d[1];
            if (a === 'place') return !D.npcs.some(function (n) { return n.nx === tx && n.ny === ty; });
            return !blockedFor(tx, ty);
        });
        var want = 'place';
        if (D.kind === 'waltz' && ringOf(D.me.x, D.me.y) <= 2) {
            var t = ringNext(D.me.x, D.me.y), dx = t[0] - D.me.x, dy = t[1] - D.me.y;
            names.forEach(function (a) { if (ACTS[a][0] === dx && ACTS[a][1] === dy) want = a; });
        } else if (Math.random() < 0.5) want = pick(names);
        if (Math.random() < BLIND_LEAD) D.cue = pick(names);                  // leads without looking
        else D.cue = safe.indexOf(want) >= 0 ? want : safe.length ? pick(safe) : want;
    }

    function danceAct(a) {
        if (!D || D.over) return;
        var b = D.beats[D.i], stepBeat = b !== '-', loss = 0, notes = [];
        var me = D.me, tx = me.x, ty = me.y;

        if (stepBeat && a === 'wait') { loss += 1; notes.push('Wrong beat: that was a step, and you held still. Your partner stumbles.'); }
        else if (!stepBeat && a !== 'wait') { loss += 1; notes.push('Wrong beat: that was the second half of a slow, and you stepped. Your partner stumbles.'); }
        else if (stepBeat) {
            if (D.role === 'follow' && D.cue && a !== D.cue) { loss += BACKLEAD_COST; notes.push('You back-lead.'); }
            tx += ACTS[a][0]; ty += ACTS[a][1];
        }

        if (tx !== me.x || ty !== me.y) {
            var hit = blockedFor(tx, ty);
            if (hit) {
                loss += 1;
                notes.push(hit === 'wall' ? 'You bump into the wall.' : 'You bump into another couple.');
            } else { me.x = tx; me.y = ty; }
        }
        var bumped = false;
        D.npcs.forEach(function (n) {
            if (n.nx === me.x && n.ny === me.y && !(n.x === me.x && n.y === me.y)) { holdNpc(n); bumped = true; }
        });
        if (bumped) {
            resolveNpcs(me);
            loss += 1;
            notes.push('A couple bumps into you.');
        }
        D.npcs.forEach(function (n) { n.x = n.nx; n.y = n.ny; n.ph = n.nph; n.hx = n.nhx; n.hy = n.nhy; });

        loss = Math.min(1, loss);   // at most one life per beat
        D.lives = Math.max(0, D.lives - loss);
        D.msg = notes.join(' ') + (loss ? ' (−' + (loss === 1 ? '1 life' : '½ life') + ')' : '');
        D.i++;

        if (D.lives <= 0) { endDance(false); return; }
        if (D.i >= D.beats.length) { endDance(true); return; }
        if (D.i % D.len === 0) chooseDrifters();
        planBeat();
        makeCue();
        renderDance();
    }

    function endDance(won) {
        D.over = true;
        G.mode = 'text';
        root.classList.remove('cms-dancing');
        hud.hidden = true; pad.hidden = true; form.hidden = false;
        showScreen('out');
        var p = D.partner;
        if (won) {
            say('The last note rings out. You and ' + p.name + ' finish together, a little out of breath. ' +
                subjP(p.p).charAt(0).toUpperCase() + subjP(p.p).slice(1) + ' ' + verbS(p.p, 'laugh') + ' and ' + verbS(p.p, 'thank') + ' you for the dance.');
            say('Around you the room glows. For a moment, everything that happened tonight, the screen on the wall, the city, the market, the hotel, seems to have been leading here.');
            pause(function () { enterStage(5); });
        } else {
            if (D.msg) say(D.msg);
            say(p.name + ' sighs, lets go of your hand, and walks off the floor in the middle of the song. You stand there alone for a moment while the music keeps going without you.');
            pause(retryStage, '(Press Enter to go back to the edge of the ballroom.)');
        }
        input.focus({ preventScroll: true });
    }

    /* --- Dance rendering ------------------------------------------------- */

    var CUE_TEXT = { place: 'step in place', up: '↑ step up', down: '↓ step down', left: '← step left', right: '→ step right', wait: 'wait' };

    function renderDance() {
        drawFloor();
        var i = D.i, start = i - (i % D.len), beats = [];
        for (var k = start; k < Math.min(D.beats.length, start + D.len * 3); k++) {
            beats.push('<span class="' + (k === i ? 'cms-now' : k < i ? 'cms-done' : '') + '">' + D.beats[k] + '</span>');
        }
        var hearts = '';
        for (var h = 1; h <= DANCE_LIVES; h++) {
            hearts += '<span class="cms-heart' + (D.lives >= h ? '' : D.lives >= h - 0.5 ? ' cms-half' : ' cms-empty') + '">♥</span>';
        }
        var b = D.beats[i], what = b === '-' ? 'hold the slow: wait' : b === 'S' ? 'slow: step' : 'quick: step';
        hud.innerHTML =
            '<div class="cms-hud-row"><span><b>' + D.name + '</b> with ' + esc(D.partner.name) + '</span>' +
            '<span>Beat <b>' + (i + 1) + '</b> / ' + D.beats.length + '</span>' +
            '<span class="cms-lives" aria-label="' + D.lives + ' lives">' + hearts + '</span></div>' +
            '<div class="cms-timeline" aria-label="Rhythm">' + beats.join(' ') + '</div>' +
            '<div class="cms-cue">' + (D.role === 'follow'
                ? 'Your partner leads: <b>' + CUE_TEXT[D.cue] + '</b>'
                : 'This beat: <b>' + what + '</b>. You lead.') + '</div>' +
            '<div class="cms-msg" aria-live="polite">' + (D.msg ? esc(D.msg) : '&nbsp;') + '</div>';
    }

    function drawFloor() {
        var s = sizeCanvas(), ctx = s.ctx, w = s.w, h = s.h;
        var t = Math.floor(Math.min((w - 8) / FW, (h - 8) / FH)), ox = Math.floor((w - t * FW) / 2), oy = Math.floor((h - t * FH) / 2);
        var x, y;
        for (x = 0; x < FW; x++) for (y = 0; y < FH; y++) {
            ctx.fillStyle = (x + y) % 2 ? 'rgba(214,170,120,0.10)' : 'rgba(214,170,120,0.06)';
            ctx.fillRect(ox + x * t, oy + y * t, t, t);
        }
        ctx.strokeStyle = 'rgba(255,255,255,0.25)';
        ctx.lineWidth = 2;
        ctx.strokeRect(ox - 1, oy - 1, t * FW + 2, t * FH + 2);

        function center(px, py) { return [ox + px * t + t / 2, oy + py * t + t / 2]; }
        function couple(px, py, c1, c2, mark) {
            var c = center(px, py), r = t * 0.19;
            [[-0.18, c1], [0.18, c2]].forEach(function (d, k) {
                ctx.beginPath();
                ctx.arc(c[0] + d[0] * t, c[1], r, 0, Math.PI * 2);
                ctx.fillStyle = d[1];
                ctx.fill();
                if (mark === k) { ctx.lineWidth = 2; ctx.strokeStyle = '#ffffff'; ctx.stroke(); }
            });
        }

        // Where couples are about to step: dashed outlines.
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1.5;
        D.npcs.forEach(function (n) {
            if (n.nx === n.x && n.ny === n.y) return;
            var c = center(n.nx, n.ny);
            ctx.strokeStyle = 'rgba(255,255,255,0.35)';
            ctx.beginPath(); ctx.arc(c[0], c[1], t * 0.36, 0, Math.PI * 2); ctx.stroke();
        });
        ctx.setLineDash([]);

        D.npcs.forEach(function (n) {
            couple(n.x, n.y, '#8a93a8', '#b5a3ad', -1);
            if (n.drift) {
                // A couple about to drift: a small amber arrow.
                var c = center(n.x, n.y), dx = n.drift[0], dy = n.drift[1], L = t * 0.42;
                ctx.strokeStyle = '#ffd86b'; ctx.fillStyle = '#ffd86b'; ctx.lineWidth = 2;
                ctx.beginPath(); ctx.moveTo(c[0] + dx * t * 0.25, c[1] + dy * t * 0.25); ctx.lineTo(c[0] + dx * L, c[1] + dy * L); ctx.stroke();
                ctx.beginPath();
                ctx.arc(c[0] + dx * L, c[1] + dy * L, 2.5, 0, Math.PI * 2); ctx.fill();
            }
        });
        // You: the leader is blue, the follower pink; your dancer is outlined.
        couple(D.me.x, D.me.y, '#8ea0ff', '#f2a7c3', D.role === 'lead' ? 0 : 1);

        // Follow: the cue as an arrow from your couple.
        if (D.role === 'follow' && D.cue && D.cue !== 'wait' && D.cue !== 'place') {
            var d = ACTS[D.cue], c = center(D.me.x, D.me.y);
            ctx.strokeStyle = '#8ea0ff'; ctx.lineWidth = 2.5;
            ctx.beginPath(); ctx.moveTo(c[0] + d[0] * t * 0.35, c[1] + d[1] * t * 0.35); ctx.lineTo(c[0] + d[0] * t * 0.75, c[1] + d[1] * t * 0.75); ctx.stroke();
        }
    }

    root.addEventListener('keydown', function (e) {
        if (G.mode !== 'dance' || e.ctrlKey || e.metaKey || e.altKey) return;
        var k = e.key.length === 1 ? e.key.toLowerCase() : e.key, a = null;
        if (k === 'ArrowUp' || k === 'w' || k === 'k') a = 'up';
        else if (k === 'ArrowDown' || k === 's' || k === 'j') a = 'down';
        else if (k === 'ArrowLeft' || k === 'a' || k === 'h') a = 'left';
        else if (k === 'ArrowRight' || k === 'd' || k === 'l') a = 'right';
        else if (k === ' ' || k === 'Spacebar') a = 'place';
        else if (k === 'z' || k === '.') a = 'wait';
        if (!a) return;
        e.preventDefault();
        if (!e.repeat) danceAct(a);
    });

    pad.addEventListener('click', function (e) {
        var b = e.target.closest('button[data-act]');
        if (!b || G.mode !== 'dance') return;
        danceAct(b.getAttribute('data-act'));
        root.focus({ preventScroll: true });
    });

    window.addEventListener('resize', redraw);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(redraw);

    /* --- Boot ------------------------------------------------------------ */

    var saved = store.load(), first = saved && saved.stage >= 0 && saved.stage <= 5 ? saved.stage : 0;
    enterStage(first);
})();
