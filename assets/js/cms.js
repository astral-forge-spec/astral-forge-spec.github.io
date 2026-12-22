/* Countably Many Steps: an interactive fiction with some other things in it.

   Stage 0  (no title)          after dinner, a chatbot on a wall
   Stage 1  The Street          a city at night; the way out is north
   Stage 2  The Market at Noon  shops with games: NIM, Chomp, Mastermind
   Stage 3  The Hotel           countable or not, then two guards and two doors
   Stage 4  The Ballroom        find a partner, then a turn-based dance
   Stage 5  A Break             back at the machine; a tower defense game
                                (cms-td.js) that can't be won fairly
   Stage 6  The Journal         home; finish the day's journal from memory
   Stage 7  Go North            a loud, deadly forest; an old man; a quiet
                                3D maze with bombs; the treasure
   Stage 8  The Treasure        back where it started; OTTO has something to say
   Stage 9  (the end)           the title, and restart

   Text and places live in /assets/js/cms-world.js. The how-to-play page is
   /countably-many-steps/; keep its rules in sync with the tuning below.

   Mounted into <div id="cms">. Progress (the current stage, the step count
   and a little of the story so far) is saved in localStorage under "cms.v1". */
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
    var TRIP_CHANCE = 1 / 12;      // dancing in street shoes: chance to trip on each beat
    var BLIND_LEAD = 0.12;         // follow: chance your leader leads without looking
    var END_STAGE = 9;             // the final title screen
    var TD_HINTS = [3, 5, 8];      // stage 5: losses before each of OTTO's hints
    // Dance floor (NashHack's): walls round the edge, a roped-off centre.
    var HW = 27, HH = 11, RX0 = 5, RX1 = 21, RY0 = 4, RY1 = 6, CX = 13;

    /* --- DOM ------------------------------------------------------------- */

    root.innerHTML =
        '<div class="cms-screen">' +
            '<div class="cms-panel" hidden></div>' +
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
    var panel = root.querySelector('.cms-panel');
    var screenEl = root.querySelector('.cms-screen');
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

    // Typewriter: text appears in el one letter at a time. Enter skips ahead.
    var typing = null;
    function typewrite(el, text, done) {
        var i = 0, tid;
        G.mode = 'typing';
        setPrompt('', 'Press Enter to skip ahead', 'Skip');
        typing = {
            finish: function () {
                clearInterval(tid);
                el.textContent += text.slice(i);
                i = text.length;
                typing = null;
                scrollOut();
                G.mode = 'text';
                done();
            },
            cancel: function () { clearInterval(tid); typing = null; }
        };
        tid = setInterval(function () {
            if (i >= text.length) { typing.finish(); return; }
            el.textContent += text[i++];
            if (i % 8 === 0) scrollOut();
        }, 24);
    }

    /* --- Game state ------------------------------------------------------ */

    // mode: text (typing commands), title (stage card), pause (waiting for
    // Enter), dance, end (the final title screen).
    var G = { stage: 0, mode: 'text', st: {}, inv: [], pending: null, confirmRestart: false, fallbacks: 0, steps: 0, story: {} };

    // Every step counts: walking, every move in a shop game, every dance
    // beat, failed attempts included. Stage 8 reads the total back to you.
    // G.story remembers what happened on this run, for the later stages:
    // wake ('dream' or 'otto'), shop, dance, partner, tdTries.
    function saveGame() { store.save({ stage: G.stage, steps: G.steps, story: G.story }); }
    function resetRun() { G.steps = 0; G.story = {}; }
    function step() { G.steps++; saveGame(); }

    // A machine's screen: the whole game box turns into a dark terminal.
    function terminal(on) {
        if (on === root.classList.contains('cms-terminal')) return;
        root.classList.toggle('cms-terminal', on);
        clearOut();
    }

    // The board drawn above the story while you play a shop's game.
    function showPanel(on) {
        panel.hidden = !on;
        screenEl.classList.toggle('cms-split', on);
        if (!on) panel.innerHTML = '';
    }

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
        5: { name: 'A Break', cmds: [
                ['click / tap', 'when there is something on a screen to click'],
                ['1  2  3 …', 'number keys pick things on a screen'],
                ['Space', 'gets things going'],
                ['Enter', 'carry on when the story pauses']] },
        6: { name: 'The Journal', cmds: [
                ['Enter', 'carry on, or skip ahead while text is appearing'],
                ['(just type)', 'when a screen is waiting for you, type and press Enter']] },
        7: { name: 'Go North', cmds: [
                ['n, ne, e, se, s, sw, w, nw', 'walk'],
                ['look / l, listen', 'take it all in again'],
                ['examine [thing] / x', 'look closely at something'],
                ['wait / z', 'let a moment pass'],
                ['talk to [someone]', 'talk to someone']] },
        8: { name: 'The Treasure', cmds: [
                ['open [thing]', 'open something'],
                ['Enter', 'carry on when the story pauses']] },
        9: { name: '** Countably Many Steps **', lines: [],
             foot: 'Type restart to play again.' }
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

    // Split text into lines no wider than maxW, in the current font.
    function wrapLines(ctx, text, maxW) {
        var lines = [], line = '';
        String(text).split(' ').forEach(function (w) {
            var next = line ? line + ' ' + w : w;
            if (line && ctx.measureText(next).width > maxW) { lines.push(line); line = w; }
            else line = next;
        });
        if (line) lines.push(line);
        return lines;
    }

    // Title cards. Everything is measured first (wrapping long lines,
    // shrinking a long title, stacking commands that don't fit side by
    // side), then the whole block is centred vertically.
    function drawCard(n) {
        var c = CARDS[n], s = sizeCanvas(), ctx = s.ctx, w = s.w, h = s.h;
        var serif = cssVar('--serif', 'Georgia, serif'), mono = cssVar('--mono', 'monospace');
        var accent = cssVar('--accent', '#caeaea'), fg = cssVar('--fg', '#e4e1da'), muted = cssVar('--muted', '#9a968e');
        var maxW = w - 40, ops = [];

        // A block of wrapped, centred text.
        function para(font, color, text, lineH, gapAfter) {
            ctx.font = font;
            var lines = wrapLines(ctx, text, maxW);
            ops.push({ h: lines.length * lineH + (gapAfter || 0), draw: function (y) {
                ctx.font = font; ctx.fillStyle = color; ctx.textAlign = 'center';
                lines.forEach(function (l, i) { ctx.fillText(l, w / 2, y + (i + 0.8) * lineH); });
            } });
        }

        para('600 14px ' + serif, muted, n === END_STAGE ? 'THE END' : 'STAGE ' + n, 20, 6);

        var big = Math.max(26, Math.min(46, w / 13));
        ctx.font = '700 ' + big + 'px ' + serif;
        while (big > 20 && ctx.measureText(c.name).width > maxW) { big -= 2; ctx.font = '700 ' + big + 'px ' + serif; }
        para('700 ' + big + 'px ' + serif, accent, c.name, Math.round(big * 1.2), 6);
        ops.push({ h: 30, draw: function (y) {
            ctx.strokeStyle = 'rgba(255,255,255,0.14)';
            ctx.beginPath(); ctx.moveTo(w / 2 - 60, y + 6); ctx.lineTo(w / 2 + 60, y + 6); ctx.stroke();
        } });

        var rows = c.cmds || [];
        if (rows.length) {
            para('italic 15px ' + serif, muted, 'Commands you may need', 22, 6);
            // Side by side if every row fits; otherwise each command above its description.
            var half = w / 2 - 30, side = w >= 520;
            rows.forEach(function (r) {
                ctx.font = '13px ' + mono; if (ctx.measureText(r[0]).width > half) side = false;
                ctx.font = '16px ' + serif; if (ctx.measureText(r[1]).width > half) side = false;
            });
            rows.forEach(function (r) {
                if (side) {
                    ops.push({ h: 27, draw: function (y) {
                        ctx.textAlign = 'right'; ctx.fillStyle = accent; ctx.font = '13px ' + mono;
                        ctx.fillText(r[0], w / 2 - 10, y + 17);
                        ctx.textAlign = 'left'; ctx.fillStyle = fg; ctx.font = '16px ' + serif;
                        ctx.fillText(r[1], w / 2 + 10, y + 17);
                    } });
                } else {
                    para('13px ' + mono, accent, r[0], 18);
                    para('15px ' + serif, fg, r[1], 19, 10);
                }
            });
            ops.push({ h: 8, draw: function () {} });
        }
        (c.lines || []).forEach(function (l) { para('17px ' + serif, fg, l, 24, 8); });
        if (c.note) para('italic 15px ' + serif, fg, c.note, 20, 8);
        para('italic 14px ' + serif, muted, c.foot || 'Not every command is here. For all of them, see How to play below.', 19, 14);
        if (n !== END_STAGE) para('600 16px ' + serif, accent, 'Press Enter to begin', 22);

        var total = ops.reduce(function (t, o) { return t + o.h; }, 0), y = Math.max(12, (h - total) / 2);
        ctx.textBaseline = 'alphabetic';
        ops.forEach(function (o) { o.draw(y); y += o.h; });
    }

    function showCard(n) {
        G.mode = n === END_STAGE ? 'end' : 'title';
        G.card = n;
        hud.hidden = true; pad.hidden = true; form.hidden = false;
        showScreen('canvas');
        drawCard(n);
        if (n === END_STAGE) setPrompt('>', 'Type restart to play again', 'Enter');
        else setPrompt('', 'Press Enter to begin', 'Begin');
    }

    function redraw() {
        if (canvas.hidden) return;
        if (G.card && G.mode !== 'dance') drawCard(G.card);
    }

    /* --- Stage flow ------------------------------------------------------ */

    function enterStage(n) {
        if (TD) stopTD();
        if (typing) typing.cancel();
        G.quiet = false;
        G.stage = n;
        G.st = {};
        G.inv = [];
        G.fallbacks = 0;
        saveGame();
        terminal(false);
        showPanel(false);
        clearOut();
        if (n === 0) { G.card = null; showScreen('out'); STAGES[0].start(); }
        else showCard(n);
    }

    function beginStage() {
        G.card = null;
        showScreen('out');
        showPanel(false);
        clearOut();
        STAGES[G.stage].start(false);
    }

    // After a failure: back to the start of the same stage, without the card.
    function retryStage() {
        if (TD) stopTD();
        if (typing) typing.cancel();
        G.quiet = false;
        G.st = {};
        G.inv = [];
        terminal(false);
        showPanel(false);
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
        if (G.mode === 'typing') { if (typing) typing.finish(); return; }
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
            if (c === 'restart') { resetRun(); enterStage(0); }
            return;
        }

        if (!G.quiet) echo(raw);
        if (G.confirmRestart) {
            G.confirmRestart = false;
            if (c === 'restart' || c === 'yes' || c === 'y') { resetRun(); enterStage(0); return; }
            say('All right, carrying on.');
        }
        if (c === 'restart' && G.stage > 0) {
            G.confirmRestart = true;
            say('Start over from the very beginning? Type `restart` again to confirm.');
            return;
        }
        if (c === 'restart') { resetRun(); enterStage(0); return; }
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
    });
    hud.addEventListener('click', function () { if (G.mode === 'dance') root.focus({ preventScroll: true }); });

    // Shop boards: clicking plays a move exactly as if it had been typed.
    panel.addEventListener('click', function (e) {
        var g = G.st.game, b = e.target.closest('button');
        if (!b || !g || g.over || G.mode !== 'text') return;
        var cmd = b.getAttribute('data-cmd'), mm = b.getAttribute('data-mm');
        if (cmd) { handle(cmd); return; }
        if (!mm) return;
        mm = mm.split(' ');
        if (mm[0] === 'add' && g.cur.length < 4) g.cur.push(mm[1]);
        else if (mm[0] === 'del') g.cur.splice(+mm[1], 1);
        else if (mm[0] === 'clear') g.cur = [];
        GAMES[G.st.shop.game].show(g);
    });
    // Chomp: light up everything a bite would take. Lights Out: the lamp and its neighbours.
    panel.addEventListener('mouseover', function (e) {
        var b = e.target.closest('.cms-sq[data-c]'), l = e.target.closest('.cms-lamp');
        panel.querySelectorAll('.cms-hot').forEach(function (x) { x.classList.remove('cms-hot'); });
        if (l) {
            var i = +l.getAttribute('data-i'), r0 = Math.floor(i / 5), c0 = i % 5;
            panel.querySelectorAll('.cms-lamp').forEach(function (x) {
                var j = +x.getAttribute('data-i'), r = Math.floor(j / 5), c = j % 5;
                if (Math.abs(r - r0) + Math.abs(c - c0) <= 1) x.classList.add('cms-hot');
            });
        }
        if (!b) return;
        var c = +b.getAttribute('data-c'), r = +b.getAttribute('data-r');
        panel.querySelectorAll('.cms-sq[data-c]').forEach(function (x) {
            if (+x.getAttribute('data-c') >= c && +x.getAttribute('data-r') >= r) x.classList.add('cms-hot');
        });
    });
    panel.addEventListener('mouseleave', function () {
        panel.querySelectorAll('.cms-hot').forEach(function (x) { x.classList.remove('cms-hot'); });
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
            sayAll(W.intro);
            pause(function () {
                terminal(true);
                textMode('You typed:');
                screenSays('"Hey, my name is OTTO, how are you doing?"');
            });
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
                G.story.wake = 'otto';
                G.story.magic = raw.trim().slice(0, 80);
                pause(function () {
                    terminal(false);
                    say('The face on the screen goes perfectly still. The street seems to fold in on itself, like a page being turned, and the ground comes up gently to meet you.');
                    pause(function () { enterStage(1); });
                });
                return;
            }
            screenSays('"' + otto(t) + '"');
            G.st.chats++;
            if (G.st.chats >= CHAT_TURNS) {
                G.story.wake = 'dream';
                pause(function () {
                    terminal(false);
                    say('You feel a little bit dizzy, so you lay down on the ground.');
                    say('The brick is cool against your cheek. The last thing you see is the green face on the screen, blinking slowly, as if it were waiting for you to type something else.');
                    pause(function () { enterStage(1); });
                });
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
                step();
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
        marketSigns();
    }

    // Which roads you can take, and how to get to every shop sign in sight.
    function dirName(dx, dy) {
        for (var i = 0; i < DIR_ORDER.length; i++) if (DIR_ORDER[i][0] === dx && DIR_ORDER[i][1] === dy) return DIR_ORDER[i][2];
        return '';
    }
    function marketSigns() {
        var p = G.st.pos, roads = [], signs = [];
        DIR_ORDER.forEach(function (d) {
            if (Math.abs(p[0] + d[0]) <= 2 && Math.abs(p[1] + d[1]) <= 2) roads.push(d[2]);
        });
        Object.keys(W.shops).forEach(function (k) {
            var xy = k.split(',').map(Number), dx = xy[0] - p[0], dy = xy[1] - p[1];
            if ((!dx && !dy) || Math.max(Math.abs(dx), Math.abs(dy)) > 2) return;
            var sx = Math.sign(dx), sy = Math.sign(dy), diag = Math.min(Math.abs(dx), Math.abs(dy)), way = [];
            for (var i = 0; i < diag; i++) way.push(dirName(sx, sy));
            for (i = 0; i < Math.max(Math.abs(dx), Math.abs(dy)) - diag; i++) way.push(dirName(Math.abs(dx) > diag ? sx : 0, Math.abs(dy) > diag ? sy : 0));
            signs.push({ n: way.length, text: W.shops[k].name + (W.shops[k].closed ? ' (closed)' : '') + ': ' +
                (way.length > 1 && way[0] !== way[1] ? way[0] + ', then ' + way[1] : way.join(', ')) });
        });
        if (G.st.pos[0] !== 0 || G.st.pos[1] !== 0) {
            var fx = -Math.sign(p[0]), fy = -Math.sign(p[1]);
            if (Math.max(Math.abs(p[0]), Math.abs(p[1])) <= 2) {
                var fw = [], ad = Math.min(Math.abs(p[0]), Math.abs(p[1]));
                for (var j = 0; j < ad; j++) fw.push(dirName(fx, fy));
                for (j = 0; j < Math.max(Math.abs(p[0]), Math.abs(p[1])) - ad; j++) fw.push(dirName(Math.abs(p[0]) > ad ? fx : 0, Math.abs(p[1]) > ad ? fy : 0));
                signs.push({ n: fw.length, text: 'The fountain: ' + (fw.length > 1 && fw[0] !== fw[1] ? fw[0] + ', then ' + fw[1] : fw.join(', ')) });
            }
        }
        signs.sort(function (a, b) { return a.n - b.n; });
        out(esc('Roads lead ' + listDirs(roads) + '.'), 'cms-exits');
        if (signs.length) out('Signs in sight: ' + signs.map(function (x) { return esc(x.text); }).join(' · ') + '.', 'cms-exits');
    }

    // The shop games are drawn in the panel above the story. Anything with
    // data-cmd is clickable and is played exactly as if it had been typed.
    function board(g, html, note) {
        panel.innerHTML = '<div class="cms-board-head">' + esc(G.st.shop ? G.st.shop.name : '') + '</div>' +
            html + '<div class="cms-board-note">' + fmt(g.over ? '' : note || '') + '</div>';
        panel.classList.toggle('cms-off', !!g.over);
        showPanel(true);
        scrollOut();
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
            var h = '<div class="cms-nim">';
            g.piles.forEach(function (v, i) {
                h += '<div class="cms-pile"><span class="cms-pile-n">' + (i + 1) + '</span>';
                for (var k = 0; k < v; k++) {
                    var cmd = 'take ' + (v - k) + ' from pile ' + (i + 1);
                    h += '<button type="button" class="cms-coin" data-cmd="' + cmd + '" aria-label="' + cmd + '"></button>';
                }
                if (g.last && g.last[0] === i) for (k = 0; k < g.last[1]; k++) h += '<span class="cms-coin cms-gone"></span>';
                h += '</div>';
            });
            board(g, h + '</div>', g.last
                ? 'The numismatist took ' + g.last[1] + ' from pile ' + (g.last[0] + 1) + ' (faded). Your move: click a coin to take it and every coin to its right.'
                : 'Your move: click a coin to take it and every coin to its right.');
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
            g.last = null;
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
            g.last = [from, take];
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
            var h = '<div class="cms-chomp" style="--n:' + g.n + '">';
            for (var r = g.n; r >= 1; r--) {
                h += '<span class="cms-axis">' + r + '</span>';
                for (var c = 0; c < g.n; c++) {
                    var name = COLS[c] + r;
                    if (g.h[c] >= r) {
                        h += '<button type="button" class="cms-sq' + (c === 0 && r === 1 ? ' cms-poison' : '') +
                            '" data-c="' + c + '" data-r="' + r + '" data-cmd="bite ' + name + '" aria-label="bite ' + name + '">' +
                            (c === 0 && r === 1 ? '✕' : '') + '</button>';
                    } else h += '<span class="cms-sq ' + (g.prev && g.prev[c] >= r ? 'cms-gone' : 'cms-empty') + '"></span>';
                }
            }
            h += '<span></span>';
            for (c = 0; c < g.n; c++) h += '<span class="cms-axis">' + COLS[c] + '</span>';
            board(g, h + '</div>', (g.last ? 'The chocolatier bit ' + g.last + ' (faded). ' : '') +
                'Your move: click a square to bite it, along with everything above it and to its right. Don\'t eat the ✕.');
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
            g.prev = null; g.last = null;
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
            g.prev = g.h;
            g.h = chompBite(g.h, choice[0], choice[1]);
            g.last = COLS[choice[0]] + choice[1];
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
            return { code: code, tries: [], cur: [] };
        },
        show: function (g) {
            var peg = function (l, attrs) {
                return l ? '<' + (attrs ? 'button type="button" ' + attrs : 'span') + ' class="cms-peg cms-peg-' + l + '" title="' + MM_COLORS[l] + '">' +
                    l.toUpperCase() + '</' + (attrs ? 'button' : 'span') + '>' : '<span class="cms-peg cms-hole"></span>';
            };
            var h = '<div class="cms-mm"><div class="cms-mm-rows">';
            for (var i = 0; i < MM_GUESSES; i++) {
                var t = g.tries[i], now = i === g.tries.length && !g.over, k;
                h += '<div class="cms-mm-row' + (now ? ' cms-mm-now' : '') + '"><span class="cms-axis">' + (i + 1) + '</span>';
                for (k = 0; k < 4; k++) {
                    if (t) h += peg(t.g[k]);
                    else if (now) h += peg(g.cur[k], 'data-mm="del ' + k + '" aria-label="take back ' + MM_COLORS[g.cur[k]] + '"');
                    else h += peg(null);
                }
                h += '<span class="cms-keys" aria-label="' + (t ? t.exact + ' right place, ' + t.near + ' wrong place' : '') + '">';
                for (k = 0; k < 4; k++) h += '<i class="' + (!t ? '' : k < t.exact ? 'cms-k-exact' : k < t.exact + t.near ? 'cms-k-near' : '') + '"></i>';
                h += '</span></div>';
            }
            h += '</div><div class="cms-mm-pick">';
            'roygbp'.split('').forEach(function (l) { h += peg(l, 'data-mm="add ' + l + '" aria-label="' + MM_COLORS[l] + '"'); });
            h += '<button type="button" data-mm="clear">Clear</button>';
            h += g.cur.length === 4
                ? '<button type="button" class="cms-mm-go" data-cmd="guess ' + g.cur.map(function (l) { return MM_COLORS[l]; }).join(' ') + '">Guess</button>'
                : '<button type="button" class="cms-mm-go" disabled>Guess</button>';
            board(g, h + '</div></div>', 'Click four colors, then Guess. Click a peg in your row to take it back. ' +
                'Solid dot: right color, right place. Ring: right color, wrong place.');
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
            g.cur = [];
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


    // Queen to the Corner (Wythoff's game) ---------------------------------

    var FILES = 'abcdefgh';
    // The cold squares: whoever moves the queen onto one of these wins.
    var QUEEN_COLD = (function () {
        var cold = {}, phi = (1 + Math.sqrt(5)) / 2;
        for (var k = 0; k < 8; k++) {
            var a = Math.floor(k * phi), b = a + k;
            cold[a + ',' + b] = cold[b + ',' + a] = true;
        }
        return cold;
    })();
    function queenMoves(q) {
        var mv = [];
        for (var k = 1; k <= Math.max(q[0], q[1]); k++) {
            if (q[0] - k >= 0) mv.push([q[0] - k, q[1]]);
            if (q[1] - k >= 0) mv.push([q[0], q[1] - k]);
            if (q[0] - k >= 0 && q[1] - k >= 0) mv.push([q[0] - k, q[1] - k]);
        }
        return mv;
    }
    function sqName(q) { return FILES[q[0]] + (q[1] + 1); }

    var QUEEN = {
        rules: 'One queen on the board. We take turns moving it, and you go first. The queen only ever moves toward the corner: left, down, or diagonally down and to the left, as far as you like. Whoever moves it into the corner, a1, wins. Say, for example, `move to c3`.',
        make: function () {
            var q;
            do { q = [2 + rand(6), 2 + rand(6)]; } while (q[0] === q[1] || QUEEN_COLD[q.join(',')]);
            return { q: q };
        },
        show: function (g) {
            var h = '<div class="cms-queen">', legal = {};
            queenMoves(g.q).forEach(function (m) { legal[m.join(',')] = true; });
            for (var r = 7; r >= 0; r--) {
                h += '<span class="cms-axis">' + (r + 1) + '</span>';
                for (var c = 0; c < 8; c++) {
                    var k = c + ',' + r, cls = 'cms-cell ' + ((c + r) % 2 ? 'cms-light' : 'cms-dark') + (!c && !r ? ' cms-goal' : '') +
                        (g.from && g.from.join(',') === k ? ' cms-was' : '');
                    var mark = g.q[0] === c && g.q[1] === r ? '♛' : !c && !r ? '★' : '';
                    if (legal[k]) h += '<button type="button" class="' + cls + ' cms-can" data-cmd="move to ' + sqName([c, r]) + '" aria-label="move to ' + sqName([c, r]) + '">' + mark + '</button>';
                    else h += '<span class="' + cls + (mark === '♛' ? ' cms-here' : '') + '">' + mark + '</span>';
                }
            }
            h += '<span></span>';
            for (c = 0; c < 8; c++) h += '<span class="cms-axis">' + FILES[c] + '</span>';
            board(g, h + '</div>', (g.from ? 'The chess dealer moved the queen from ' + sqName(g.from) + ' (outlined). ' : '') +
                'Your move: click a highlighted square to move the queen there.');
        },
        move: function (g, c) {
            var m = c.match(/^(?:move|go|queen|q|move queen|move the queen|slide)?\s*(?:to|on)?\s*([a-h])\s*([1-8])$/);
            if (!m) return { bad: 'The chess dealer taps the board. "Name a square, like `move to c3`."' };
            var to = [FILES.indexOf(m[1]), +m[2] - 1];
            if (!queenMoves(g.q).some(function (x) { return x[0] === to[0] && x[1] === to[1]; }))
                return { bad: '"The queen can\'t go there. Left, down, or diagonally down-left only."' };
            g.q = to; g.from = null;
            say('You move the queen to ' + sqName(to) + '.');
            if (!to[0] && !to[1]) return { win: true };
            var mv = queenMoves(g.q), pickM = null;
            if (Math.random() > SHOP_SLIP) pickM = mv.filter(function (x) { return QUEEN_COLD[x.join(',')]; })[0] || null;
            if (!pickM) pickM = pick(mv);
            g.from = g.q; g.q = pickM;
            say('The chess dealer moves the queen to ' + sqName(pickM) + '.');
            if (!pickM[0] && !pickM[1]) return { lose: true };
            return {};
        },
        win: 'The queen lands in the corner. The chess dealer tips over their own king, out of habit, and hands you the dance shoes from the top of the clock.',
        lose: 'The chess dealer slides the queen into the corner. "Checkmate," they say, although it isn\'t. The chessboards around the shop all start to spin.'
    };

    // Notakto --------------------------------------------------------------

    var LINES3 = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
    function hasLine(m) { return LINES3.some(function (l) { return l.every(function (i) { return m >> i & 1; }); }); }
    var notaktoMemo = {};
    // True if the player to move can win: some move doesn't make a line and leaves a lost position.
    function notaktoWins(m) {
        if (m in notaktoMemo) return notaktoMemo[m];
        var res = false;
        for (var i = 0; i < 9 && !res; i++) if (!(m >> i & 1) && !hasLine(m | 1 << i) && !notaktoWins(m | 1 << i)) res = true;
        return (notaktoMemo[m] = res);
    }
    // Cells: index = row * 3 + col, row 0 at the top. Names: a–c, 1–3 from the bottom.
    function cellName(i) { return 'abc'[i % 3] + (3 - Math.floor(i / 3)); }

    var NOTAKTO = {
        rules: 'Tic-tac-toe, except we both stitch x\'s. We take turns, and you go first. Whoever completes a line of three x\'s, in a row, a column or a diagonal, loses. Say, for example, `stitch b2`.',
        make: function () { return { m: 0 }; },
        show: function (g) {
            var h = '<div class="cms-nk">';
            for (var i = 0; i < 9; i++) {
                if (g.m >> i & 1) h += '<span class="cms-nk-cell' + (g.last === i ? ' cms-was' : '') + '">✕</span>';
                else h += '<button type="button" class="cms-nk-cell" data-cmd="stitch ' + cellName(i) + '" aria-label="stitch ' + cellName(i) + '"></button>';
            }
            board(g, h + '</div>', (g.last !== undefined && g.last !== null ? 'The embroiderer stitched ' + cellName(g.last) + ' (outlined). ' : '') +
                'Your move: click an empty square. Don\'t complete a line of three.');
        },
        move: function (g, c) {
            var m = c.match(/^(?:stitch|mark|x|put an? x on|put x on|play|sew)?\s*(?:on|at|in)?\s*([a-c])\s*([1-3])$/);
            if (!m) return { bad: 'The embroiderer holds up a needle. "Name a square, like `stitch b2`."' };
            var i = (3 - +m[2]) * 3 + 'abc'.indexOf(m[1]);
            if (g.m >> i & 1) return { bad: '"That square already has an x."' };
            g.m |= 1 << i; g.last = null;
            say('You stitch an x on ' + cellName(i) + '.');
            if (hasLine(g.m)) { say('That makes a line of three.'); return { lose: true }; }
            var free = [], good = [], safe = [];
            for (var j = 0; j < 9; j++) if (!(g.m >> j & 1)) {
                free.push(j);
                if (!hasLine(g.m | 1 << j)) { safe.push(j); if (!notaktoWins(g.m | 1 << j)) good.push(j); }
            }
            var mv = Math.random() > SHOP_SLIP && good.length ? pick(good) : safe.length ? pick(safe) : pick(free);
            g.m |= 1 << mv; g.last = mv;
            say('The embroiderer stitches an x on ' + cellName(mv) + '.');
            if (hasLine(g.m)) { say('That makes a line of three: the embroiderer had nowhere else to go.'); return { win: true }; }
            return {};
        },
        win: 'The embroiderer looks at the line of three for a long time, then snips the thread. "Well stitched." They take the dance shoes down from the wall and hand them to you.',
        lose: 'The embroiderer smiles and ties off your thread. The x\'s on every sampler in the shop start to multiply, until the walls are nothing but x\'s.'
    };

    // Lights Out -----------------------------------------------------------

    var LIGHTS_LIMIT = 20;
    function lightsPress(g, i) {
        var r = Math.floor(i / 5), c = i % 5;
        [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
            var rr = r + d[0], cc = c + d[1];
            if (rr >= 0 && rr < 5 && cc >= 0 && cc < 5) g.on[rr * 5 + cc] = !g.on[rr * 5 + cc];
        });
    }
    function lampName(i) { return 'abcde'[i % 5] + (5 - Math.floor(i / 5)); }

    var LIGHTS = {
        rules: 'This panel is wired wrong, and you\'re going to fix it. Pressing a lamp switches it, and the lamps above, below, left and right of it: on goes off, off goes on. Switch every lamp off within ' + LIGHTS_LIMIT + ' presses. Say, for example, `press c3`.',
        make: function () {
            var g = { on: [], used: 0 };
            for (var i = 0; i < 25; i++) g.on.push(false);
            var cells = [];
            for (i = 0; i < 25; i++) cells.push(i);
            var presses = shuffle(cells).slice(0, 6 + rand(4));
            presses.forEach(function (j) { lightsPress(g, j); });
            if (g.on.every(function (x) { return !x; })) lightsPress(g, 12);
            return g;
        },
        show: function (g) {
            var h = '<div class="cms-lights">';
            for (var i = 0; i < 25; i++) {
                h += '<button type="button" class="cms-lamp' + (g.on[i] ? ' cms-on' : '') + '" data-i="' + i + '" data-cmd="press ' + lampName(i) + '" aria-label="press ' +
                    lampName(i) + (g.on[i] ? ', lit' : ', off') + '"></button>';
            }
            board(g, h + '</div>', 'Presses left: ' + (LIGHTS_LIMIT - g.used) + '. Click a lamp to switch it and its neighbours.');
        },
        move: function (g, c) {
            var m = c.match(/^(?:press|push|switch|toggle|click|flip|turn|hit)?\s*(?:on|off)?\s*([a-e])\s*([1-5])$/);
            if (!m) return { bad: 'The lamplighter points at the panel. "Name a lamp, like `press c3`."' };
            var i = (5 - +m[2]) * 5 + 'abcde'.indexOf(m[1]);
            lightsPress(g, i);
            g.used++;
            var lit = g.on.filter(Boolean).length;
            say('You press ' + lampName(i) + '. ' + (lit ? lit + ' lamp' + (lit > 1 ? 's are' : ' is') + ' still on.' : 'Every lamp goes dark.'));
            if (!lit) return { win: true };
            if (g.used >= LIGHTS_LIMIT) return { lose: true };
            return {};
        },
        win: 'In the sudden dark, the lamplighter claps. "Nobody\'s managed that since the wiring went wrong." They unhook the dance shoes and hand them to you.',
        lose: 'You\'re out of presses. The lamplighter sighs. Every lamp in the shop flares at once, brighter and brighter, until there is nothing but light.'
    };

    // Dots and Boxes -------------------------------------------------------
    // 2 x 3 boxes. With perfect play the second player wins, so the box maker
    // moves first and plays perfectly (apart from the odd slip).

    var DB_R = 2, DB_C = 3, DB_H = (DB_R + 1) * DB_C, DB_E = DB_H + DB_R * (DB_C + 1);
    var DB_BOXES = (function () {
        var b = [];
        for (var r = 0; r < DB_R; r++) for (var c = 0; c < DB_C; c++)
            b.push([r * DB_C + c, (r + 1) * DB_C + c, DB_H + r * (DB_C + 1) + c, DB_H + r * (DB_C + 1) + c + 1]);
        return b;
    })();
    function dbGain(m, e) {
        var m2 = m | 1 << e, n = 0;
        DB_BOXES.forEach(function (b) { if (b.indexOf(e) >= 0 && b.every(function (x) { return m2 >> x & 1; })) n++; });
        return n;
    }
    var dbMemo = null;
    // Best (my boxes - your boxes) from here on, for the player to move.
    function dbValue(m) {
        if (!dbMemo) { dbMemo = new Int8Array(1 << DB_E); dbMemo.fill(-128); }
        if (dbMemo[m] !== -128) return dbMemo[m];
        var best = -99, any = false;
        for (var e = 0; e < DB_E; e++) if (!(m >> e & 1)) {
            any = true;
            var gn = dbGain(m, e), v = gn ? gn + dbValue(m | 1 << e) : -dbValue(m | 1 << e);
            if (v > best) best = v;
        }
        return (dbMemo[m] = any ? best : 0);
    }
    // Dots: columns a-d, rows 1-3 from the bottom. Edge e joins two dots.
    function dbDots(e) {
        var r, c;
        if (e < DB_H) { r = Math.floor(e / DB_C); c = e % DB_C; return [[c, r], [c + 1, r]]; }
        e -= DB_H; r = Math.floor(e / (DB_C + 1)); c = e % (DB_C + 1); return [[c, r], [c, r + 1]];
    }
    function dotName(d) { return 'abcd'[d[0]] + (DB_R + 1 - d[1]); }
    function edgeName(e) { var d = dbDots(e); return dotName(d[0]) + '-' + dotName(d[1]); }

    var BOXES = {
        rules: 'A grid of dots. We take turns drawing a ribbon between two dots next to each other. Whoever closes the fourth side of a box claims it, and must draw again. Most boxes wins. I\'ll go first, since it\'s my shop. Click between two dots, or say, for example, `a1-b1`.',
        make: function () {
            var g = { m: 0, own: [], mine: 0, theirs: 0, lastO: [] };
            this.owner(g);
            return g;
        },
        // The box maker's turn: keeps drawing while it closes boxes.
        owner: function (g) {
            g.lastO = [];
            while (g.m !== (1 << DB_E) - 1) {
                var best = null, bv = -99, free = [];
                for (var e = 0; e < DB_E; e++) if (!(g.m >> e & 1)) {
                    free.push(e);
                    var gn = dbGain(g.m, e), v = gn ? gn + dbValue(g.m | 1 << e) : -dbValue(g.m | 1 << e);
                    if (v > bv) { bv = v; best = e; }
                }
                if (Math.random() < SHOP_SLIP) best = pick(free);
                var got = this.draw(g, best, 'B');
                g.lastO.push(best);
                if (!got) break;
            }
        },
        draw: function (g, e, who) {
            var m2 = g.m | 1 << e, n = 0;
            DB_BOXES.forEach(function (b, i) {
                if (b.indexOf(e) >= 0 && b.every(function (x) { return m2 >> x & 1; })) { g.own[i] = who; n++; }
            });
            g.m = m2;
            if (who === 'B') g.theirs += n; else g.mine += n;
            return n;
        },
        show: function (g) {
            var h = '<div class="cms-db" style="--c:' + DB_C + '">';
            for (var y = 0; y <= 2 * DB_R; y++) for (var x = 0; x <= 2 * DB_C; x++) {
                var e = -1;
                if (y % 2 === 0 && x % 2 === 0) { h += '<span class="cms-dot"></span>'; continue; }
                if (y % 2 === 1 && x % 2 === 1) {
                    var o = g.own[((y - 1) / 2) * DB_C + (x - 1) / 2];
                    h += '<span class="cms-box' + (o ? ' cms-box-' + o : '') + '">' + (o === 'Y' ? 'you' : o ? 'B' : '') + '</span>';
                    continue;
                }
                if (y % 2 === 0) e = (y / 2) * DB_C + (x - 1) / 2;
                else e = DB_H + ((y - 1) / 2) * (DB_C + 1) + x / 2;
                var cls = 'cms-edge ' + (y % 2 === 0 ? 'cms-h' : 'cms-v');
                if (g.m >> e & 1) h += '<span class="' + cls + ' cms-drawn' + (g.lastO.indexOf(e) >= 0 ? ' cms-was' : '') + '"></span>';
                else h += '<button type="button" class="' + cls + '" data-cmd="' + edgeName(e) + '" aria-label="draw ' + edgeName(e) + '"></button>';
            }
            board(g, h + '</div>', 'You ' + g.mine + ', box maker ' + g.theirs + '. ' +
                (g.lastO.length ? 'The box maker\'s ribbons are outlined. ' : '') + 'Your move: click between two dots.');
        },
        move: function (g, c) {
            var m = c.match(/^(?:draw|line|ribbon|connect|join|tie)?\s*([a-d])\s*([1-3])\s*(?:-|to|and|,)?\s*([a-d])\s*([1-3])$/), e = -1;
            if (m) {
                var a = ['abcd'.indexOf(m[1]), DB_R + 1 - +m[2]], b = ['abcd'.indexOf(m[3]), DB_R + 1 - +m[4]];
                for (var i = 0; i < DB_E; i++) {
                    var d = dbDots(i);
                    if ((d[0] + '' === a + '' && d[1] + '' === b + '') || (d[0] + '' === b + '' && d[1] + '' === a + '')) e = i;
                }
            }
            if (e < 0) return { bad: 'The box maker holds up a ribbon. "Two dots next to each other, like `a1-b1`."' };
            if (g.m >> e & 1) return { bad: '"There\'s already a ribbon there."' };
            var got = this.draw(g, e, 'Y');
            g.lastO = [];
            say('You draw a ribbon from ' + edgeName(e).replace('-', ' to ') + (got ? ', and close ' + (got > 1 ? 'two boxes' : 'a box') + '. Draw again.' : '.'));
            if (!got && g.m !== (1 << DB_E) - 1) {
                this.owner(g);
                say('The box maker draws ' + g.lastO.length + ' ribbon' + (g.lastO.length > 1 ? 's' : '') + '. You ' + g.mine + ', box maker ' + g.theirs + '.');
            }
            if (g.m === (1 << DB_E) - 1) return g.mine > g.theirs ? { win: true } : { lose: true };
            return {};
        },
        win: 'Every ribbon is drawn, and most of the boxes are yours. The box maker ties a bow on the box with the dance shoes in it, and hands it to you.',
        lose: 'Every ribbon is drawn, and most of the boxes are the box maker\'s. The ribbons on every wall begin to unwind, faster and faster, wrapping the whole shop up like a present.'
    };

    var GAMES = { nim: NIM, chomp: CHOMP, mastermind: MASTERMIND, queen: QUEEN, notakto: NOTAKTO, lights: LIGHTS, boxes: BOXES };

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
                step();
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
                showPanel(false);
                return;
            }
            if (/^(l|look|board|show|status|look at board)$/.test(c)) { game.show(st.game); return; }
            if (/^(help|rules|how|explain|talk|talk to .*|ask .*)$/.test(c)) { say('"' + game.rules + '" (Or `leave`, if you\'d rather not.)'); return; }
            if (/^(i|inv|inventory)$/.test(c)) { inventory(); return; }
            var r = game.move(st.game, c);
            if (r.bad) { say(r.bad); return; }
            step();
            if (r.win || r.lose) { st.game.over = true; game.show(st.game); }
            if (r.win) {
                say(game.win);
                addItem('dance shoes');
                G.story.shop = st.shop.game;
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
                step();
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
        waltz: { name: 'Waltz', pattern: ['Q', 'Q', 'Q'], reps: 12, couples: 'PPPNNNSB',
                 intro: 'The band starts a waltz. One, two, three; one, two, three. Couples rise and fall and travel around the room, counterclockwise, like a slow river.' },
        rumba: { name: 'Rumba', pattern: ['S', '-', 'Q', 'Q'], reps: 9, couples: 'PPPNNNSB',
                 intro: 'The band starts a rumba: slow, quick, quick. Couples settle into their own small spots on the floor and stay there, swaying.' },
        mambo: { name: 'Mambo', pattern: ['Q', 'Q', 'S', '-'], reps: 9, couples: 'PPPNNNSB',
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
                st.wait = 2;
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
                say('You sit on a chair, swap your street shoes for your dance shoes, and stand up. Suede soles on a wooden floor: you feel lighter already.');
                this.tick();
                return;
            }
            if ((m = c.match(/^(?:ask|invite)\s+(.*?)\s*(?:to|for)\s+(?:a\s+)?dance$/)) || /^(dance with|ask .*dance)/.test(c)) {
                if (!st.notice) {
                    say('You look around, but nobody is looking your way just now.');
                    this.tick();
                    return;
                }
                var p = st.notice;
                say('You walk over and ask ' + p.name + ' to dance. ' + subjP(p.p).charAt(0).toUpperCase() + subjP(p.p).slice(1) + ' ' +
                    verbS(p.p, 'smile') + '. "I\'d love to."');
                if (st.role === 'follow') say(p.name + ' will lead. You\'ll see each step coming as a cue; follow it, or back-lead if you must.');
                else say('You\'ll lead. ' + p.name + ' will follow wherever you go.');
                if (!st.shoes) say('You\'re still in your street shoes. The floor is polished, and their soles feel slippery on it.');
                var kind = pick(['waltz', 'rumba', 'mambo']);
                say(DANCES[kind].intro);
                pause(function () { startDance(kind, st.role, p, st.shoes); }, '(Press Enter to start dancing.)');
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
            if (st.wait > 0) { st.wait--; if (st.wait > 0) { say(pick(W.passersby)); return; } }
            var choices = W.partners.filter(function (p) { return p.name !== st.last; });
            var p = pick(choices);
            st.notice = { name: p.name, p: p.p, desc: p.desc, left: NOTICE_TURNS };
            say(p.name + ', ' + p.desc + ', notices you and catches your eye.');
        }
    };

    /* --- The dance ------------------------------------------------------- */
    // The floor is NashHack's: a ring of floor around a roped-off centre, and
    // every couple takes two tiles, the leader and the follower in front.
    // Each key press is one beat. Other couples only move on step beats.

    var D = null;

    // Waltz: couples travel counterclockwise (the line of dance). Rumba and
    // mambo: couples rock back and forth on their own spot.
    var COUPLES = {
        P: { name: 'pros', waltz: 'one tile a beat along the line of dance; step aside when blocked, but run into you if you stand still',
             spot: 'rock back and forth on their spot; wait if you are in the way' },
        N: { name: 'newcomers', waltz: 'sometimes stop, sometimes drift sideways without looking, even into you',
             spot: 'rock back and forth, and sometimes drift sideways without looking, even into you' },
        S: { name: 'showboats', waltz: 'two tiles in one beat, then pose for a beat',
             spot: 'rock back and forth every other beat, posing in between' },
        B: { name: 'bulldozers', waltz: 'one tile a beat; never step aside, and barge into you if you are in the way',
             spot: 'rock back and forth, and barge into you if you are in the way' }
    };

    function lod(x, y) {
        if (y < RY0) return x < RX0 ? [0, 1] : [-1, 0];
        if (y > RY1) return x > RX1 ? [0, -1] : [1, 0];
        if (x < RX0) return [0, 1];
        return [0, -1];
    }
    function isWall(x, y) { return x <= 0 || y <= 0 || x >= HW - 1 || y >= HH - 1; }
    function isRope(x, y) { return x >= RX0 && x <= RX1 && y >= RY0 && y <= RY1; }
    function coupleTiles(c) { return [[c.x, c.y], [c.x + c.d[0], c.y + c.d[1]]]; }
    function sameDir(a, b) { return a[0] === b[0] && a[1] === b[1]; }

    // What occupies (x, y), ignoring couple `self`: 'wall', 'rope', a couple, or null.
    function occupant(x, y, self) {
        if (isWall(x, y)) return 'wall';
        if (isRope(x, y)) return 'rope';
        var all = [D.me].concat(D.couples);
        for (var i = 0; i < all.length; i++) {
            if (all[i] === self) continue;
            var t = coupleTiles(all[i]);
            if ((t[0][0] === x && t[0][1] === y) || (t[1][0] === x && t[1][1] === y)) return all[i];
        }
        return null;
    }
    // Couple c moved to (x, y) facing d: what would it hit?
    function blockAt(c, x, y, d) {
        return occupant(x, y, c) || occupant(x + d[0], y + d[1], c);
    }
    function whatName(o) {
        if (o === 'wall') return 'the wall';
        if (o === 'rope') return 'the rope';
        return 'a couple of ' + COUPLES[o.t].name;
    }

    var ACTS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
    function actOf(d) {
        if (!d) return 'place';
        for (var k in ACTS) if (sameDir(ACTS[k], d)) return k;
        return 'place';
    }

    function startDance(kind, role, partner, shoes) {
        var dn = DANCES[kind], beats = [];
        for (var r = 0; r < dn.reps; r++) beats = beats.concat(dn.pattern);
        D = { kind: kind, name: dn.name, role: role, partner: partner, beats: beats, len: dn.pattern.length,
              i: 0, lives: DANCE_LIVES, couples: [], cue: null, msg: '', over: false,
              travel: kind === 'waltz', shoes: shoes };
        D.me = { x: CX + 4, y: 2, d: [-1, 0] };
        D.me.hx = D.me.x; D.me.hy = D.me.y;

        var track = [];
        for (var y = 1; y < HH - 1; y++) for (var x = 1; x < HW - 1; x++) if (!isRope(x, y)) track.push([x, y]);
        dn.couples.split('').forEach(function (t) {
            for (var tries = 0; tries < 500; tries++) {
                var p = track[rand(track.length)], d = D.travel ? lod(p[0], p[1]) : pick([[1, 0], [-1, 0], [0, 1], [0, -1]]);
                var c = { t: t, x: p[0], y: p[1], d: d, hx: p[0], hy: p[1], ph: 0, phase: rand(2) };
                if (Math.abs(p[0] - D.me.x) + Math.abs(p[1] - D.me.y) < 5) continue;
                if (blockAt(c, c.x, c.y, d)) continue;
                // A spot dancer needs room to rock one tile forward.
                if (!D.travel && blockAt(c, c.x + d[0], c.y + d[1], d)) continue;
                D.couples.push(c);
                break;
            }
        });
        makeCue();
        G.mode = 'dance';
        G.card = null;
        form.hidden = true;
        root.querySelector('.cms-screen').hidden = true;
        hud.hidden = false;
        pad.hidden = false;
        renderDance();
        root.focus({ preventScroll: true });
    }

    // Can your couple step in direction d right now without hitting anything?
    function freeStep(d) {
        var me = D.me;
        if (d[0] === -me.d[0] && d[1] === -me.d[1]) return true;   // a reverse spins in place
        return !blockAt(me, me.x + d[0], me.y + d[1], d);
    }

    // Follow: what your partner leads this beat.
    function makeCue() {
        D.cue = null;
        if (D.role !== 'follow') return;
        if (D.beats[D.i] === '-') { D.cue = 'wait'; return; }
        var me = D.me, dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        if (Math.random() < BLIND_LEAD) {
            // Leads without looking: straight on, or anywhere on a spot dance.
            D.cue = actOf(D.travel ? me.d : pick(dirs.concat([null])));
            return;
        }
        if (D.travel) {
            var l = lod(me.x, me.y), l2 = lod(me.x + 2 * me.d[0], me.y + 2 * me.d[1]);
            var cands = [l2, l, me.d, [me.d[1], -me.d[0]], [-me.d[1], me.d[0]]].filter(function (d) {
                return (d[0] * l[0] + d[1] * l[1] >= 0 || d[0] * l2[0] + d[1] * l2[1] > 0) &&
                       !(d[0] === -me.d[0] && d[1] === -me.d[1]);
            });
            for (var i = 0; i < cands.length; i++) if (freeStep(cands[i])) { D.cue = actOf(cands[i]); return; }
            D.cue = 'place';
            return;
        }
        // Spot dance: drift back toward your spot, otherwise rock or stay.
        var hx = Math.sign(me.hx - me.x), hy = Math.sign(me.hy - me.y);
        if ((hx || hy) && Math.abs(me.hx - me.x) + Math.abs(me.hy - me.y) > 1) {
            var home = hx ? [hx, 0] : [0, hy];
            if (freeStep(home)) { D.cue = actOf(home); return; }
        }
        if (Math.random() < 0.5) { D.cue = 'place'; return; }
        var free = dirs.filter(freeStep);
        D.cue = free.length ? actOf(pick(free)) : 'place';
    }

    function danceAct(a) {
        if (!D || D.over) return;
        var b = D.beats[D.i], stepBeat = b !== '-', loss = 0, notes = [], me = D.me;
        var hit = function (n, msg) { loss += n; notes.push(msg); };
        var was = [me.x, me.y, me.d[0], me.d[1]].join();

        if (stepBeat && a === 'wait') hit(1, 'Wrong beat: that was a step, and you held still. Your partner stumbles.');
        else if (!stepBeat && a !== 'wait') hit(1, 'Wrong beat: that was the second half of a slow, and you stepped. Your partner stumbles.');
        else if (stepBeat) {
            if (D.role === 'follow' && D.cue && a !== D.cue) hit(BACKLEAD_COST, 'You back-lead.');
            if (a !== 'place') {
                var d = ACTS[a];
                if (d[0] === -me.d[0] && d[1] === -me.d[1]) {
                    // Reverse: the couple spins in place, swapping tiles.
                    me.x += me.d[0]; me.y += me.d[1];
                    me.d = d;
                } else {
                    var nx = me.x + d[0], ny = me.y + d[1];
                    var hitF = occupant(nx + d[0], ny + d[1], me), hitL = occupant(nx, ny, me);
                    var leadIsYou = D.role === 'lead';
                    if (hitF) hit(1, (leadIsYou ? 'Your partner backs into ' : 'You back into ') + whatName(hitF) + '!');
                    else if (hitL) hit(1, (leadIsYou ? 'You bump into ' : 'Your partner bumps into ') + whatName(hitL) + '.');
                    else { me.x = nx; me.y = ny; me.d = d; }
                }
            }
        }

        // Standing still in a waltz: the couples behind you run into you.
        D.still = [me.x, me.y, me.d[0], me.d[1]].join() === was;
        if (!D.shoes && Math.random() < TRIP_CHANCE) hit(1, 'Your street shoes slip on the polished floor, and you trip!');

        // The other couples move on step beats only.
        if (stepBeat) D.couples.forEach(function (c) { if (D.travel) travelCouple(c, hit); else spotCouple(c, hit); });

        loss = Math.min(1, loss);   // at most one life per beat
        D.lives = Math.max(0, D.lives - loss);
        D.msg = notes.join(' ') + (loss ? ' (−' + (loss === 1 ? '1 life' : '½ life') + ')' : '');
        D.i++;
        step();

        if (D.lives <= 0) { endDance(false); return; }
        if (D.i >= D.beats.length) { endDance(true); return; }
        makeCue();
        renderDance();
    }

    // Waltz: NashHack's couples, one beat at a time.
    function travelCouple(c, hit) {
        var steps = 1;
        if (c.t === 'N') {
            var r = Math.random();
            if (r < 0.25) return;
            if (r < 0.45) { driftCouple(c, hit); return; }
        }
        if (c.t === 'S') { c.phase = (c.phase + 1) % 2; if (c.phase === 0) return; steps = 2; }
        for (var s = 0; s < steps; s++) {
            var d = lod(c.x, c.y), nx = c.x + d[0], ny = c.y + d[1];
            var o = blockAt(c, nx, ny, d);
            if (!o) { c.x = nx; c.y = ny; c.d = d; continue; }
            if (c.t === 'B' && o === D.me) { hit(1, 'A couple of bulldozers barges into you!'); break; }
            if (o === D.me && D.still) { hit(1, 'You stood still in the line of dance, and a couple of ' + COUPLES[c.t].name + ' runs into you from behind!'); break; }
            if (c.t === 'P' || c.t === 'S') sidestep(c);
            break;
        }
    }

    // Rumba and mambo: rock one tile forward, then back, on the same spot.
    function spotCouple(c, hit) {
        if (c.t === 'S') { c.phase = (c.phase + 1) % 2; if (c.phase === 0) return; }
        if (c.t === 'N' && Math.random() < 0.2) {
            if (driftCouple(c, hit)) { c.hx = c.x - c.ph * c.d[0]; c.hy = c.y - c.ph * c.d[1]; }
            return;
        }
        var ph = c.ph ^ 1, x = c.hx + ph * c.d[0], y = c.hy + ph * c.d[1];
        var o = blockAt(c, x, y, c.d);
        if (!o) { c.x = x; c.y = y; c.ph = ph; return; }
        if (c.t === 'B' && o === D.me) hit(1, 'A couple of bulldozers barges into you!');
    }

    // A newcomer's drift doesn't look where it goes: it can bump your couple.
    function driftCouple(c, hit) {
        var p = Math.random() < 0.5 ? [c.d[1], -c.d[0]] : [-c.d[1], c.d[0]];
        var o = blockAt(c, c.x + p[0], c.y + p[1], c.d);
        if (o === D.me) { hit(1, 'A couple of newcomers drifts into you!'); return false; }
        if (!o) { c.x += p[0]; c.y += p[1]; return true; }
        return false;
    }

    function sidestep(c) {
        var p = [[c.d[1], -c.d[0]], [-c.d[1], c.d[0]]];
        if (Math.random() < 0.5) p.reverse();
        for (var i = 0; i < 2; i++) {
            if (!blockAt(c, c.x + p[i][0], c.y + p[i][1], c.d)) { c.x += p[i][0]; c.y += p[i][1]; return; }
        }
    }

    function endDance(won) {
        D.over = true;
        G.mode = 'text';
        hud.hidden = true; pad.hidden = true; form.hidden = false;
        root.querySelector('.cms-screen').hidden = false;
        showScreen('out');
        var p = D.partner;
        if (won) {
            say('The last note rings out. You and ' + p.name + ' finish together, a little out of breath. ' +
                subjP(p.p).charAt(0).toUpperCase() + subjP(p.p).slice(1) + ' ' + verbS(p.p, 'laugh') + ' and ' + verbS(p.p, 'thank') + ' you for the dance.');
            say('Around you the room glows. For a moment, everything that happened tonight, the screen on the wall, the city, the market, the hotel, seems to have been leading here.');
            G.story.dance = D.kind;
            G.story.partner = { name: p.name, p: p.p };
            pause(function () { enterStage(5); });
        } else {
            if (D.msg) say(D.msg);
            say(p.name + ' sighs, lets go of your hand, and walks off the floor in the middle of the song. You stand there alone for a moment while the music keeps going without you.');
            pause(retryStage, '(Press Enter to go back to the edge of the ballroom.)');
        }
        input.focus({ preventScroll: true });
    }

    /* --- Dance rendering: NashHack's floor ------------------------------- */

    var CUE_TEXT = { place: 'step in place', up: '↑', down: '↓', left: '←', right: '→', wait: 'wait' };

    function danceCell(x, y) {
        var me = D.me, t = coupleTiles(me);
        if (x === t[0][0] && y === t[0][1]) return '<span class="nh-lead' + (D.role === 'lead' ? ' nh-you' : '') + '">@</span>';
        if (x === t[1][0] && y === t[1][1]) return '<span class="nh-follow' + (D.role === 'follow' ? ' nh-you' : '') + '">@</span>';
        for (var i = 0; i < D.couples.length; i++) {
            var c = D.couples[i], ct = coupleTiles(c);
            if (x === ct[0][0] && y === ct[0][1]) return '<span class="nh-c nh-c-' + c.t + '">' + c.t + '</span>';
            if (x === ct[1][0] && y === ct[1][1]) return '<span class="nh-c nh-c-' + c.t + '">' + c.t.toLowerCase() + '</span>';
        }
        if (isWall(x, y)) return '<span class="nh-w">#</span>';
        if (isRope(x, y)) {
            var ch = ' ';
            if ((x === RX0 || x === RX1) && (y === RY0 || y === RY1)) ch = '+';
            else if (!D.travel) ch = y === RY0 || y === RY1 ? '-' : x === RX0 || x === RX1 ? '|' : ' ';
            else if (y === RY0) ch = '&lt;';
            else if (y === RY1) ch = '&gt;';
            else if (x === RX0) ch = 'v';
            else if (x === RX1) ch = '^';
            return '<span class="nh-rope">' + ch + '</span>';
        }
        return '<span class="nh-f">.</span>';
    }

    function renderDance() {
        var i = D.i, start = i - (i % D.len), beats = [], rows = [], x, y;
        for (var k = start; k < Math.min(D.beats.length, start + D.len * 3); k++) {
            beats.push('<span class="' + (k === i ? 'cms-now' : k < i ? 'cms-done' : '') + '">' + D.beats[k] + '</span>');
        }
        var hearts = '';
        for (var h = 1; h <= DANCE_LIVES; h++) {
            hearts += '<span class="cms-heart' + (D.lives >= h ? '' : D.lives >= h - 0.5 ? ' cms-half' : ' cms-empty') + '">♥</span>';
        }
        for (y = 0; y < HH; y++) { var row = ''; for (x = 0; x < HW; x++) row += danceCell(x, y); rows.push(row); }
        var b = D.beats[i], what = b === '-' ? 'hold the slow: wait' : b === 'S' ? 'slow: step' : 'quick: step';
        var kinds = Object.keys(COUPLES).filter(function (t) { return DANCES[D.kind].couples.indexOf(t) >= 0; });
        hud.innerHTML =
            '<div class="cms-hud-row"><span><b>' + D.name + '</b> with ' + esc(D.partner.name) + '</span>' +
            '<span>Beat <b>' + (i + 1) + '</b> / ' + D.beats.length + '</span>' +
            '<span class="cms-lives" aria-label="' + D.lives + ' lives">' + hearts + '</span></div>' +
            '<div class="cms-timeline" aria-label="Rhythm">' + beats.join(' ') + '</div>' +
            '<div class="cms-cue">' + (D.role === 'follow'
                ? 'Your partner leads: <b>' + CUE_TEXT[D.cue] + '</b>'
                : 'This beat: <b>' + what + '</b>. You lead.') + '</div>' +
            '<pre class="nh-map cms-map" aria-label="Dance floor">' + rows.join('\n') + '</pre>' +
            '<div class="cms-legend"><span class="nh-lead">@</span> leader · <span class="nh-follow">@</span> follower (in front) · underlined is you · ' +
            (D.travel ? 'arrows on the rope show the line of dance · ' : '') +
            kinds.map(function (t) { return '<span class="nh-c nh-c-' + t + '">' + t + t.toLowerCase() + '</span> ' + COUPLES[t].name; }).join(' · ') + '</div>' +
            '<div class="cms-msg" aria-live="polite">' + (D.msg ? esc(D.msg) : '&nbsp;') + '</div>';
    }


    /* ===================================================================== */
    /* Stage 5: A Break                                                       */
    /* ===================================================================== */

    var DANCE_BEAT = {
        waltz: 'the lilting one-two-three of the waltz',
        rumba: 'the slow, swaying beat of the rumba',
        mambo: 'the bright, punchy beat of the mambo'
    };
    var TD_QUIPS = ['"Again?"', '"One more round. You need the break more than the slimes do."',
                    '"You are very determined. I like that."', '"The slimes are not personal. Probably."'];
    var TD_HINT_TEXT = [
        '"You know, I wrote that game in one night. I never got around to checking everything."',
        '"Here is a secret: the game never checks where you build."',
        '"All right, just between us: you can build on the road. Nothing can walk through a tower."'
    ];

    var TD = null;

    function startTD() {
        G.story.tdTries = (G.story.tdTries || 0) + 1;
        saveGame();
        G.mode = 'td';
        form.hidden = true;
        showScreen('canvas');
        canvas.classList.add('cms-td-on');
        root.focus({ preventScroll: true });
        TD = window.CMS_TD.mount(canvas, {
            onEnd: function (won) {
                G.mode = 'pause';
                form.hidden = false;
                setPrompt('', 'Press Enter to continue', 'Continue');
                G.pending = function () {
                    stopTD();
                    if (won) STAGES[5].won();
                    else retryStage();
                };
            }
        });
    }

    function stopTD() {
        if (!TD) return;
        TD.stop();
        TD = null;
        canvas.classList.remove('cms-td-on');
        showScreen('out');
    }

    STAGES[5] = {
        start: function (retry) {
            var s = G.story, p = s.partner || { name: 'your partner', p: 'them' };
            G.st = {};
            if (retry) { this.screen(); return; }
            textMode();
            say('"That was a great dance!" You high-five ' + p.name + ', and the music keeps playing in your ears. ' +
                'The ' + (DANCE_BEAT[s.dance] || DANCE_BEAT.waltz).slice(4) + ' keeps reminding you of how beautifully the two of you danced.');
            say('You close your eyes, to hold on to the beat a little longer...');
            pause(function () {
                clearOut();
                say('You open your eyes, and find yourself back at the machine you met after dinner.');
                if (s.wake === 'otto') {
                    say('The face on the screen is smiling at you.');
                    screenSays('"That was a great experience, wasn\'t it? I sent you there for something fun, and now I\'m bringing you back."');
                } else {
                    say('"Wait, was it all a dream?" You look around. It\'s the same street, but somehow it doesn\'t look as familiar as it should.');
                }
                pause(function () {
                    clearOut();
                    say('"I really hope I get another dance," you think. "What did ' + p.name + ' think of it? Did ' + subjP(p.p) +
                        ' actually not like it much, because I\'m still pretty new to this?"');
                    say('Before you can think any further, the screen flickers. The face goes away, and a game loads in its place: chunky grey buttons, a green field, and a title in big yellow letters.');
                    say('You\'re tired anyway, and a little entertainment sounds good.');
                    pause(function () { STAGES[5].screen(); });
                });
            });
        },

        // OTTO's terminal, before each game.
        screen: function () {
            var tries = G.story.tdTries || 0, h = -1;
            G.st = { screen: true };
            terminal(true);
            textMode('$');
            if (!tries) screenSays('"You need a break."');
            else {
                screenSays(TD_QUIPS[(tries - 1) % TD_QUIPS.length]);
                TD_HINTS.forEach(function (n, i) { if (tries >= n) h = i; });
                if (h >= 0) screenSays(TD_HINT_TEXT[h]);
            }
            screenSays('BREAKTIME DEFENSE v1.0 is loaded. Type play to ' + (tries ? 'play again.' : 'start.'));
        },

        input: function (c, raw) {
            if (!G.st.screen) { fallback(); return; }
            var t = raw.trim().toLowerCase(), m;
            if (/^(play|start|again|play again|yes|y|run|go|ok|okay|sure|\.\/breaktime|breaktime|\.\/td)$/.test(t)) { startTD(); return; }
            if (/^ls(\s+-[a-z]+)*(\s+\.?\/?)?$/.test(t)) { screenSays('src.c  src  breaktime.c  breaktime'); return; }
            if ((m = t.match(/^cat\s+(\S+)$/))) {
                var f = m[1].replace(/^\.\//, '');
                if (f === 'breaktime.c') pre(W.tdSrc, 'cms-pre cms-code');
                else if (f === 'src.c') pre(W.src, 'cms-pre cms-code');
                else if (f === 'src' || f === 'breaktime') screenSays('ELF>@@@8 @@@ ��� __libc_start_main � GLIBC_2.34 ...');
                else screenSays('cat: ' + m[1] + ': No such file or directory');
                return;
            }
            if (/^(no|n|quit|exit|stop|leave|go home|walk away)$/.test(t)) {
                screenSays('"You need a break. Trust me."');
                return;
            }
            screenSays('"' + otto(t) + '"');
        },

        won: function () {
            terminal(true);
            clearOut();
            screenSays('"Feeling better?"');
            pause(function () {
                terminal(false);
                say('You do feel better. The street is quiet now, and the screen has gone dark. It\'s late. You should probably go home.');
                pause(function () { enterStage(6); });
            });
        }
    };


    /* ===================================================================== */
    /* Stage 8: The Treasure                                                  */
    /* ===================================================================== */

    STAGES[8] = {
        start: function () {
            G.st = { tries: 0 };
            textMode();
            heading('Outside the restaurant');
            say('The light fades, and you are standing on a street you know. It\'s the evening again. There is the restaurant with the steamed-up windows, where you had dinner the night all of this started. People walk past, talking and laughing. Cars hiss by on the wet road.');
            say('You are holding the treasure: a wooden chest bound with iron, warm in your arms.');
            say('Around the corner, set into the wall, is the machine. Its screen is dark. It has been shut down.');
        },

        input: function (c) {
            var st = G.st;
            if (st.done) return;
            if (/\b(treasure|chest|box|lid)\b/.test(c) && /^(open|unlock|lift|look in|look inside|unlatch)\b/.test(c)) { this.open(); return; }
            if (/\b(machine|screen|otto|keyboard|computer)\b/.test(c)) {
                if (/^(talk|say|ask|type|hello|hi|hey)\b/.test(c) || c.match(RE_EXAMINE) || /^(turn on|switch on|start|wake|boot|press|touch|use)\b/.test(c)) {
                    say('The screen stays dark. Whatever OTTO has to say, it isn\'t ready to say it yet.');
                    return;
                }
            }
            if (/\b(treasure|chest)\b/.test(c) && c.match(RE_EXAMINE)) { say('A wooden chest bound with iron. It is warm, and very slightly humming.'); return; }
            if (/\b(restaurant|people|street|window|windows|cars)\b/.test(c) && c.match(RE_EXAMINE)) { say('Everything is exactly as you left it. Nobody seems to have noticed that you were gone.'); return; }
            if (dirOf(c)) { say('You walk a few steps, and come back. You don\'t want to go anywhere else with the chest still closed.'); return; }
            if (common(c)) return;
            st.tries++;
            say(st.tries >= 2 ? 'The chest is warm in your arms. Maybe it\'s time to open it.' : pick(FALLBACKS));
        },

        open: function () {
            G.st.done = true;
            say('You open the treasure.');
            say('Light pours out of it, brighter and brighter, until it is all you can see. The noise of the street fades: the people, the cars, the clink of plates in the restaurant. Everything disappears, except you, and the machine.');
            say('With a soft click, the machine turns itself on.');
            pause(function () {
                terminal(true);
                STAGES[8].speak(0);
            });
        },

        // OTTO's lines, one at a time, each typed out.
        speak: function (i) {
            var lines = W.finale, el;
            if (i >= lines.length) {
                pause(function () { STAGES[8].partner(); });
                return;
            }
            outEl.querySelectorAll('.cms-hint').forEach(function (x) { x.remove(); });
            el = document.createElement('p');
            el.className = 'cms-term';
            outEl.appendChild(el);
            var line = lines[i].replace('{steps}', G.steps.toLocaleString('en-US')).replace('{s}', G.steps === 1 ? '' : 's');
            typewrite(el, line, function () {
                if (i === lines.length - 1) STAGES[8].speak(i + 1);
                else pause(function () { STAGES[8].speak(i + 1); });
            });
        },

        partner: function () {
            var p = G.story.partner || { name: 'Your partner', p: 'them' };
            terminal(false);
            say('The light softens, and the street comes back, little by little: the people, the cars, the restaurant windows.');
            say('You turn around. ' + p.name + ', the person you danced with at the social, is walking toward you.');
            say('"Hey," ' + subjP(p.p) + ' ' + verbS(p.p, 'say') + '. "Want to dance another one?"');
            pause(function () { enterStage(END_STAGE); });
        }
    };

    /* ===================================================================== */
    /* Stage 7: Go North                                                      */
    /* ===================================================================== */

    // Before the old man the forest is endless and loud. He makes his spot
    // (0, 0, 0). Past |x| = 5 on the treasure's side, it goes quiet and turns
    // into a 3D maze (z from -2 to 2), with bombs. Any death restarts the
    // whole stage with a new forest, treasure and maze.
    var FOREST_MEET = 12;          // moves you must survive before the old man finds you
    var FOREST_EVENT = [3, 6];     // a timed danger every 3 to 6 moves
    var FOREST_R = 20, FOREST_Z = 2, MAZE_X = 6;
    var BOMB_TIME = 10, BOMB_EVERY = [5, 9], BOMB_ESCAPE = 8;

    var D10 = {
        north: [0, 1, 0], northeast: [1, 1, 0], east: [1, 0, 0], southeast: [1, -1, 0],
        south: [0, -1, 0], southwest: [-1, -1, 0], west: [-1, 0, 0], northwest: [-1, 1, 0],
        up: [0, 0, 1], down: [0, 0, -1]
    };
    var D10_ORDER = Object.keys(D10);
    var D8 = D10_ORDER.slice(0, 8);

    function dir10(c) {
        c = c.replace(/^(go|walk|run|head|move|step|climb|crawl)\s+/, '');
        if (/^(u|up|upward|upwards|ascend|up the ladder|upstairs)$/.test(c)) return 'up';
        if (/^(d|down|downward|downwards|descend|down the ladder|downstairs)$/.test(c)) return 'down';
        var d = dirOf(c);
        if (!d) return null;
        for (var k in D10) if (D10[k][0] === d[0] && D10[k][1] === d[1] && !D10[k][2]) return k;
        return null;
    }

    function hh(a, b, c, d) {
        var h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35) ^
                Math.imul(c + 0x27d4eb2f, 0x165667b1) ^ Math.imul(d + 0x1b873593, 0x27d4eb2f);
        h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
        return (h >>> 0) / 4294967296;
    }
    function pcode(p) { return ((p[0] + 500) * 1000 + (p[1] + 500)) * 10 + (p[2] + 5); }
    function edgeHash(seed, p, q, salt) {
        var a = pcode(p), b = pcode(q);
        return a < b ? hh(seed, a, b, salt) : hh(seed, b, a, salt);
    }
    function add3(p, d) { return [p[0] + d[0], p[1] + d[1], p[2] + d[2]]; }
    function k3(p) { return p.join(','); }

    var F = null;   // this run's forest: seed, origin, treasure, maze seed

    function rel(p) { return F.o ? [p[0] - F.o[0], p[1] - F.o[1], p[2]] : p; }
    function inMaze(r) { return F.o && r[0] * F.sx >= MAZE_X; }
    function inBounds(r) {
        return !F.o || (Math.abs(r[0]) <= FOREST_R && Math.abs(r[1]) <= FOREST_R && Math.abs(r[2]) <= FOREST_Z);
    }

    // Is there a path from p to its neighbour q (world coordinates)?
    function forestOpen(p, q) {
        var a = rel(p), b = rel(q);
        if (!inBounds(a) || !inBounds(b)) return false;
        var ma = inMaze(a), mb = inMaze(b), dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
        if (!ma && !mb) return !dz && !a[2] && !b[2] && edgeHash(F.seed, p, q, 1) < 0.55;
        if (ma !== mb) return !dz && !dy && !a[2] && !b[2];    // the quiet starts all along the line
        var T = F.t;
        if (k3(a) === k3(T) || k3(b) === k3(T)) {
            var o = k3(a) === k3(T) ? b : a;                   // the vault: only a ladder from above
            return o[0] === T[0] && o[1] === T[1] && o[2] === 1;
        }
        var r = edgeHash(F.mseed, p, q, 2);
        return dz ? r < 0.2 : dx && dy ? r < 0.28 : r < 0.42;
    }

    function forestExits(p) {
        var ex = D10_ORDER.filter(function (n) { return forestOpen(p, add3(p, D10[n])); });
        if (!ex.length && !inMaze(rel(p))) ex = D8.filter(function (n) { return inBounds(rel(add3(p, D10[n]))); });
        return ex;
    }

    // Shortest number of moves from p to any cell for which goal() is true.
    function forestBfs(p, goal, maxD) {
        var seen = {}, q = [[p, 0]], i = 0;
        seen[k3(p)] = 1;
        while (i < q.length) {
            var cur = q[i++];
            if (goal(cur[0])) return cur[1];
            if (cur[1] >= maxD) continue;
            for (var j = 0; j < D10_ORDER.length; j++) {
                var nx = add3(cur[0], D10[D10_ORDER[j]]);
                if (seen[k3(nx)] || !forestOpen(cur[0], nx)) continue;
                seen[k3(nx)] = 1;
                q.push([nx, cur[1] + 1]);
            }
        }
        return -1;
    }

    var FOREST_LOOK = [
        'Tall dark trees, close together. Their roots wind across the ground.',
        'A clearing full of ferns taller than you.',
        'A muddy slope, slick with fallen leaves.',
        'A narrow gap between thorn bushes.',
        'Birch trees, white as bone, in crooked rows.',
        'A huge hollow trunk lies across half of the way.',
        'Moss on everything, even on the moss.'
    ];
    var MAZE_LOOK = {
        '2': ['High in the canopy, on a swaying rope bridge.', 'On a platform at the very top of the trees. The wind is cold up here.'],
        '1': ['On a wooden walkway between the trunks, above the forest floor.', 'In an empty treehouse, with doorways in odd directions.'],
        '0': ['On the forest floor. It is very quiet here: no animals, no voices.', 'Among mossy stones, in perfect silence.'],
        '-1': ['In a tunnel between the roots, lit by glowing moss.', 'In a low cave under the trees. Water drips somewhere.'],
        '-2': ['Deep underground, in a cold cave.', 'In a cavern so dark that the GPS screen is the only light.']
    };

    function forestThing(p) {
        if (F.o && inMaze(rel(p))) return null;
        return hh(F.seed, pcode(p), 0, 7) < 0.3 ? W.forest.things[Math.floor(hh(F.seed, pcode(p), 0, 8) * W.forest.things.length)] : null;
    }

    function fillDir(t, d) { return t.replace(/\{dir\}/g, d); }

    function forestDie(text) {
        say(text);
        say('Everything goes dark.');
        G.st.dead = true;
        pause(retryStage, '(Press Enter to wake up.)');
    }

    function bombText(b) {
        return 'x in [' + b.x + ', ' + (b.x + 3) + '], y in [' + b.y + ', ' + (b.y + 3) + '], z in [' + b.z + ', ' + (b.z + 3) + ']';
    }
    function inBomb(b, r) {
        return r[0] >= b.x && r[0] <= b.x + 3 && r[1] >= b.y && r[1] <= b.y + 3 && r[2] >= b.z && r[2] <= b.z + 3;
    }

    function gpsLine() {
        var st = G.st;
        if (!F.o) return;
        var r = rel(st.pos), line = 'GPS: (' + r.join(', ') + ')';
        if (st.bomb) line += '   BOMB in ' + st.bomb.left + ' s: ' + bombText(st.bomb);
        out(esc(line), 'cms-term cms-gps');
    }

    function newBomb() {
        var st = G.st, r = rel(st.pos);
        for (var tries = 0; tries < 40; tries++) {
            var hit = Math.random() < 0.55, b;
            if (hit) b = { x: r[0] - rand(4), y: r[1] - rand(4), z: r[2] - rand(4) };
            else b = { x: r[0] - 5 + rand(8), y: r[1] - 5 + rand(8), z: -2 + rand(2) };
            var box = b;
            // It must be possible to get out in time.
            if (inBomb(box, r) && forestBfs(st.pos, function (q) { return !inBomb(box, rel(q)); }, BOMB_ESCAPE) < 0) continue;
            b.left = BOMB_TIME;
            return b;
        }
        return null;
    }

    STAGES[7] = {
        start: function (retry) {
            G.st = { phase: 'wake' };
            textMode();
            if (retry) say('You wake up with a start, in your own bed. It\'s morning again. Your computer\'s screen is already dark, waiting for you.');
            else {
                say('The next morning, you wake up and get ready for another fresh day of work.');
                say('You\'re halfway through your coffee when your computer\'s screen goes dark by itself. Then, letter by letter, in a light green terminal font, something appears.');
            }
            pause(function () {
                terminal(true);
                textMode('>');
                screenSays('Go north!');
            });
        },

        enterForest: function () {
            F = { seed: (Math.random() * 4294967296) >>> 0, o: null };
            var st = G.st;
            st.phase = 'forest';
            st.pos = [0, 0, 0];
            st.moves = 0;
            st.sens = [];
            st.event = null;
            st.evIn = FOREST_EVENT[0] + rand(FOREST_EVENT[1] - FOREST_EVENT[0] + 1);
            st.bomb = null;
            st.bombIn = BOMB_EVERY[0];
            terminal(false);
            say('You put down your coffee, walk out the door, and go north. And north. The streets get narrower, the houses get further apart, and then, without any warning, there is a forest.');
            say('It is the middle of the morning, but under the trees it feels like dusk. And it is loud: you have never heard so much going on at once.');
            this.arrive(true);
        },

        // The old man: his spot becomes (0, 0, 0). Pick the treasure and a
        // maze where the treasure is a fair walk away.
        meet: function () {
            var st = G.st;
            F.o = st.pos.slice();
            for (var tries = 0; tries < 200; tries++) {
                F.sx = Math.random() < 0.5 ? -1 : 1;
                F.sy = Math.random() < 0.5 ? -1 : 1;
                F.t = [F.sx * (8 + rand(8)), F.sy * (8 + rand(8)), 0];
                F.mseed = (Math.random() * 4294967296) >>> 0;
                var T = add3(F.o, F.t), d = forestBfs(st.pos, function (q) { return k3(q) === k3(T); }, 45);
                if (d >= 14) break;
            }
            st.sens = [];
            st.event = null;
            addItem('GPS');
            heading('A stump in a small clearing');
            say('An old man is sitting on a stump, as if he has been waiting for you. Around him, for some reason, the forest is calm.');
            say('"Finally," he says. "Listen carefully, because this forest is loud. The task is to get the treasure. Assume you are at (0, 0) right now, and the treasure is at (' +
                F.t[0] + ', ' + F.t[1] + '). Or, more accurately: you are at (0, 0, 0), and you want to go to (' + F.t[0] + ', ' + F.t[1] + ', 0)."');
            say('He presses a battered GPS into your hand. "This will tell you where you are. Good luck. You\'ll need it more than you think."');
            this.exits();
            gpsLine();
        },

        exits: function () {
            var ex = forestExits(G.st.pos);
            out(esc('Paths lead ' + listDirs(ex) + '.'), 'cms-exits');
        },

        // You arrive somewhere (or something happens where you stand).
        arrive: function (first) {
            var st = G.st, p = st.pos, r = rel(p), thing;
            if (!F.o && st.moves >= FOREST_MEET) { this.meet(); return; }
            st.sens = [];

            if (F.o && inMaze(r)) {
                st.lines = null;
                if (!st.quiet) {
                    st.quiet = true;
                    say('All at once, the forest goes quiet. No more voices, no more animals. Just paths, going in every direction, up and down included.');
                }
                if (k3(r) === k3(F.t)) {
                    heading('A vault under the roots');
                    say('A small stone room, deep under the roots. In the middle of it sits a wooden chest bound with iron: the treasure.');
                } else {
                    var looks = MAZE_LOOK[String(r[2])];
                    heading(r[2] > 0 ? 'In the canopy' : r[2] < 0 ? 'Under the roots' : 'The quiet forest');
                    say(looks[Math.floor(hh(F.seed, pcode(p), 0, 9) * looks.length)]);
                    if (r[2] === 1 && r[0] === F.t[0] && r[1] === F.t[1]) say('A trapdoor in the floor here has a ladder going down.');
                }
                if (!st.bomb && --st.bombIn <= 0) {
                    st.bomb = newBomb();
                    st.bombIn = BOMB_EVERY[0] + rand(BOMB_EVERY[1] - BOMB_EVERY[0] + 1);
                    if (st.bomb) say('A calm voice comes from everywhere at once: "Attention, please. A bomb is going to explode in the area ' +
                        bombText(st.bomb) + ', in ' + BOMB_TIME + ' seconds."');
                }
                this.exits();
                gpsLine();
                return;
            }

            // The loud forest.
            heading('The forest');
            say(FOREST_LOOK[Math.floor(hh(F.seed, pcode(p), 0, 3) * FOREST_LOOK.length)]);
            var ex = forestExits(p).filter(function (n) { return D10[n][2] === 0; }), lines = [];
            if (!first && --st.evIn <= 0 && ex.length) {
                st.evIn = FOREST_EVENT[0] + rand(FOREST_EVENT[1] - FOREST_EVENT[0] + 1);
                var safe = ex.filter(function (n) { return !inMaze(rel(add3(p, D10[n]))); });
                if (Math.random() < 0.5 && safe.length) {
                    var g = pick(W.forest.go), gd = pick(safe);
                    st.event = { kind: 'go', d: gd, die: g.die };
                    lines.push(fillDir(g.hear, gd));
                } else {
                    var m = pick(W.forest.move);
                    st.event = { kind: 'move', die: m.die };
                    lines.push(m.hear);
                }
            }
            // Two or three things to the sides; never every road deadly.
            var dirs = shuffle(ex.filter(function (n) { return !st.event || n !== st.event.d; })).slice(0, 2 + rand(3));
            var deadly = shuffle(W.forest.deadly.slice()), harmless = shuffle(W.forest.harmless.slice());
            var bads = dirs.map(function () { return Math.random() < 0.5; });
            var mustLeaveSafe = !(st.event && st.event.kind === 'go') && dirs.length === ex.length;
            if (mustLeaveSafe && bads.every(Boolean)) bads[bads.length - 1] = false;
            dirs.forEach(function (d, i) {
                var t = bads[i] ? deadly.pop() : harmless.pop();
                st.sens.push({ d: d, kind: bads[i] ? 'deadly' : 'harmless', t: t });
                lines.push(fillDir(t.hear, d));
            });
            // The alarm, if any, comes first; everything else in any order.
            var alarm = st.event ? lines.shift() : null;
            lines = shuffle(lines);
            if (alarm) lines.unshift(alarm);
            st.lines = lines;
            this.sayLines();
            if ((thing = forestThing(p))) say(thing.here);
            this.exits();
            gpsLine();
        },

        sayLines: function () {
            var st = G.st;
            var noise = shuffle(W.forest.noise.slice()).slice(0, 1 + rand(2));
            (st.lines || []).concat(noise).forEach(function (l, i) { say(l, i === 0 && st.event ? 'cms-alarm' : null); });
        },

        // Something that takes a second: a move (d) or waiting (null).
        turn: function (d) {
            var st = G.st, ev = st.event, harmlessText = null;
            if (d) {
                if (forestExits(st.pos).indexOf(d) < 0) {
                    say(d === 'up' || d === 'down' ? 'There\'s no way ' + d + ' from here.' : 'There\'s no path ' + d + ' from here.');
                    return;
                }
                var sn = st.sens.filter(function (x) { return x.d === d; })[0];
                if (ev && ev.kind === 'go' && d !== ev.d) { forestDie(ev.die); return; }
                if (sn && sn.kind === 'deadly') { forestDie(fillDir(sn.t.die, d)); return; }
                if (sn) harmlessText = sn.t.go;
                st.pos = add3(st.pos, D10[d]);
                st.moves++;
                step();
            } else if (ev) { forestDie(ev.die); return; }
            st.event = null;
            if (st.bomb && --st.bomb.left <= 0) {
                var inside = inBomb(st.bomb, rel(st.pos));
                st.bomb = null;
                if (inside) { forestDie('The bomb goes off. You were still inside the area.'); return; }
                say('BOOM. Somewhere close by, the bomb goes off. Leaves rain down for a long time.');
            }
            if (harmlessText) say(harmlessText);
            this.arrive(false);
        },

        input: function (c) {
            var st = G.st, d, m;
            if (st.dead) return;
            if (st.phase === 'wake') {
                if (dirOf(c) && dirOf(c)[0] === 0 && dirOf(c)[1] === 1) { this.enterForest(); return; }
                hint('You\'d better listen to your computer.');
                screenSays('Go north!');
                return;
            }
            var p = st.pos, r = rel(p), atT = F.o && k3(r) === k3(F.t);
            if ((d = dir10(c))) { this.turn(d); return; }
            if (/^(z|wait|rest|stay|stand still|hide|do nothing)$/.test(c)) { say('You stay where you are.'); this.turn(null); return; }
            if (/^(l|look|look around)$/.test(c)) { this.arrive2(); return; }
            if (/^(listen|hear|listen carefully)$/.test(c)) {
                if (st.lines && st.lines.length && !inMaze(r)) this.sayLines(); else say('It is very quiet.');
                return;
            }
            if (/^(gps|check gps|look at gps|x gps|examine gps|read gps|use gps)$/.test(c) && hasItem('GPS')) { gpsLine(); return; }
            if (atT && /\b(treasure|chest|box)\b/.test(c) && /^(get|take|pick|grab|open|lift|carry|collect|hold|touch)\b/.test(c)) { this.win(); return; }
            if (atT && /\b(treasure|chest)\b/.test(c) && c.match(RE_EXAMINE)) { say('A wooden chest bound with iron. It looks heavy, but something tells you it isn\'t.'); return; }
            if (F.o && !r[0] && !r[1] && !r[2] && /^(talk|ask|speak|say|hello|hi)\b.*/.test(c)) {
                say('"The treasure is at (' + F.t[0] + ', ' + F.t[1] + ', 0)," the old man says. "Go on. And watch your step."');
                return;
            }
            if (/^(talk|ask|speak|shout|yell|call|say)\b/.test(c)) { say('Nobody answers. The forest is too loud to hear you anyway.'); return; }
            var thing = forestThing(p);
            if ((m = c.match(RE_EXAMINE))) {
                if (thing && findThing([thing], m[1])) say(thing.x);
                else say('Nothing you need to look at more closely.');
                return;
            }
            if ((m = c.match(RE_GET) || c.match(/^(?:touch|eat|lick|taste|pick|use|move|push|pull|stack|add|open|step on|kick)\s+(.+)$/))) {
                if (thing && findThing([thing], m[1])) {
                    if (thing.deadly) forestDie(thing.touch);
                    else say(thing.touch);
                } else say('You don\'t see that here.');
                return;
            }
            if (common(c)) return;
            fallback();
        },

        arrive2: function () {
            var st = G.st, p = st.pos, r = rel(p), thing;
            if (F.o && inMaze(r)) {
                say(k3(r) === k3(F.t) ? 'A small stone vault. The chest is right in front of you.' : MAZE_LOOK[String(r[2])][Math.floor(hh(F.seed, pcode(p), 0, 9) * 2)]);
            } else {
                say(FOREST_LOOK[Math.floor(hh(F.seed, pcode(p), 0, 3) * FOREST_LOOK.length)]);
                if (st.lines) this.sayLines();
                if ((thing = forestThing(p))) say(thing.here);
                if (F.o && !r[0] && !r[1]) say('The old man is still sitting on his stump.');
            }
            this.exits();
            gpsLine();
        },

        win: function () {
            say('You lift the chest. It is lighter than you expected, and warm, as if it had been waiting for you all along.');
            say('The forest goes perfectly still. Then the light changes.');
            pause(function () { enterStage(8); });
        }
    };

    /* ===================================================================== */
    /* Stage 6: The Journal                                                   */
    /* ===================================================================== */

    var SHOP_LINE = {
        nim: 'I played a coin game against a numismatist, took the last coin, and won a pair of dance shoes.',
        chomp: 'I played a chocolate game against a chocolatier, made them eat the bitter square, and won a pair of dance shoes.',
        mastermind: 'I guessed the colors of a row of laces for a lacemaker, and won a pair of dance shoes.'
    };
    var DANCE_RHYTHM = {
        waltz: 'One, two, three. One, two, three. You can almost feel the rise and fall of it.',
        rumba: 'Slow... quick, quick. Slow... quick, quick. Swaying, and hardly moving from your spot.',
        mambo: 'Quick, quick, slow. Quick, quick, slow. Sharp and bright, rocking back and forth.'
    };
    var NUM_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
                     'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];

    function journalParts() {
        var s = G.story, p = s.partner ? s.partner.name : 'my partner';
        var first = s.wake === 'otto'
            ? 'Today, after dinner, I met an interesting machine on a wall. Its name was OTTO. I typed "' + (s.magic || 'next level') +
              '", and it sent me into a pretty fancy city, in the evening.'
            : 'Today, after dinner, I met an interesting machine on a wall. Its name was OTTO. I got so tired talking to it that I lay down, ' +
              'and dreamed about a pretty fancy city, in the evening.';
        return [
            'Dear journal,\n\n' + first + '\n\n' +
            'I walked north, down a path that got wilder and scarier, and it brought me to a market. Somehow, it was noon. ' +
            (SHOP_LINE[s.shop] || SHOP_LINE.nim) + '\n\n' +
            'Then I found a hotel with infinitely many rooms. I helped the manager give rooms to some infinitely large groups, ' +
            'and turned away the ones that were too big to count. At the end of the corridor there were two doors and two guards, ' +
            'and one of them always lied. I asked the right question.\n\n' +
            'Then I went to a social, and danced a ',
            ' with ' + p + '.\n\n' +
            'When I opened my eyes, I was back at the machine. OTTO said I needed a break, and showed me a tower defense game. ' +
            'It was really hard. I won after ',
            '.\n\nIt was a long day. Good night.'
        ];
    }

    STAGES[6] = {
        start: function () {
            G.st = { text: '', wrong: 0 };
            textMode();
            say('You had a great dance, and you played some fun games. You should probably go to sleep.');
            say('You go home, make a cup of tea, and open your laptop to write in your journal, the way you always do at the end of a long day.');
            pause(function () { STAGES[6].write(0); });
        },

        // Show the journal on the laptop: everything so far, then type part k.
        screen: function () {
            terminal(true);
            clearOut();
            out('journal.txt', 'cms-term cms-dim');
            var j = document.createElement('div');
            j.className = 'cms-journal';
            j.innerHTML = '<span></span><span class="cms-cursor" aria-hidden="true">\u2588</span>';
            outEl.appendChild(j);
            j.firstChild.textContent = G.st.text;
            scrollOut();
            return j.firstChild;
        },

        write: function (k) {
            var el = this.screen(), part = journalParts()[k];
            typewrite(el, part, function () {
                G.st.text += part;
                if (k === 0) STAGES[6].stop('dance');
                else if (k === 1) STAGES[6].stop('tries');
                else pause(function () {
                    terminal(false);
                    say('You save the file, close the laptop, and go to sleep.');
                    pause(function () { enterStage(7); });
                });
            });
        },

        // The journal stops: you have to remember something.
        stop: function (what) {
            var p = G.story.partner ? G.story.partner.name : 'your partner';
            pause(function () {
                terminal(false);
                if (what === 'dance') {
                    say('Your fingers stop above the keys. What was the dance you danced with ' + p + '?');
                    say('You remember the music, and the floor, and ' + p + '\'s face when the song ended. But the name of the dance...');
                } else {
                    say('Your fingers stop again. How many tries did it take you to win that game?');
                    say('You remember losing. You remember winning. You try to count.');
                }
                pause(function () {
                    STAGES[6].screen();
                    G.st.ask = what;
                    G.st.wrong = 0;
                    G.quiet = true;
                    textMode('');
                    setPrompt('', what === 'dance' ? 'Type the name of the dance' : 'Type the number of tries', 'Enter');
                });
            });
        },

        input: function (c, raw) {
            var st = G.st, s = G.story;
            if (!st.ask) { fallback(); return; }
            // Only your latest guess and thought stay on the screen.
            outEl.querySelectorAll('.cms-hint').forEach(function (x) { x.remove(); });
            var guess = '"' + raw.trim() + '"? ';
            var hint = function (t) { say(guess + t, 'cms-hint'); };
            if (st.ask === 'dance') {
                var dance = s.dance || 'waltz', said = c.replace(/^(a|an|the)\s+/, '');
                if (said === dance) { this.answer(dance, 1); return; }
                st.wrong++;
                if (said.length >= 2 && dance.indexOf(said) === 0) hint('Almost. You want the whole word.');
                else if (st.wrong >= 4) hint('No... Was it a waltz, a rumba, or a mambo?');
                else if (st.wrong >= 2) hint('No... You hum the beat to yourself. ' + DANCE_RHYTHM[dance]);
                else hint('No, that wasn\'t it.');
                return;
            }
            var n = /^\d+$/.test(c) ? +c : NUM_WORDS.indexOf(c.replace(/\s+(tries|try|times|time)$/, ''));
            if (/^\d+\s+(tries|try|times|time)$/.test(c)) n = parseInt(c, 10);
            var want = s.tdTries || 1;
            if (n === want) { this.answer(String(n) + (n === 1 ? ' try' : ' tries'), 2); return; }
            if (n < 0 || isNaN(n)) hint('Just the number.');
            else hint(n < want ? 'No, it took more tries than that.' : 'No, it was fewer than that.');
        },

        answer: function (word, next) {
            G.st.ask = null;
            G.quiet = false;
            G.st.text += word;
            this.write(next);
        }
    };

    root.addEventListener('keydown', function (e) {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (TD && e.target === root) {
            if (G.mode === 'td' && TD.key(e.key.length === 1 ? e.key.toLowerCase() : e.key)) e.preventDefault();
            else if (G.mode === 'pause' && e.key === 'Enter') { e.preventDefault(); handle(''); }
            return;
        }
        if (G.mode !== 'dance') return;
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

    window.addEventListener('resize', function () { if (TD) TD.resize(); else redraw(); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(redraw);

    /* --- Boot ------------------------------------------------------------ */

    var saved = store.load(), first = saved && saved.stage >= 0 && saved.stage <= END_STAGE ? saved.stage : 0;
    G.steps = saved && saved.steps > 0 ? saved.steps : 0;
    G.story = saved && saved.story && typeof saved.story === 'object' ? saved.story : {};
    enterStage(first);
})();
