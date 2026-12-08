/* After Hours: interactive fiction with a ballroom at the end.

   The engine: state, parser, turns, side quests, saving, the arrow-key dance
   floor (trimmed from NashHack's heats) and rendering. The world (rooms,
   items, stages) is in afterhours-world.js, which must load first.

   Mounted into <div id="afterhours">. In Node (no DOM) it exports its
   internals instead, for scripted playthroughs. */
(function () {
    'use strict';

    var MAKE_WORLD = typeof AH_WORLD !== 'undefined' ? AH_WORLD : require('./afterhours-world.js');

    /* --- Tuning ---------------------------------------------------------- */

    var SAVE_KEY = 'afterhours-v1';
    var FIRST_HINT = 30, HINT_EVERY = 22;   // "You have a sense that..." timing, in turns
    var PRES_NEEDED = 4;                    // presentability needed for a yes at the social
    var START_BATTERY = 50;
    var LOG_MAX = 400;

    // The dance: one Waltz, one lap, at most 3 collisions.
    var DANCE = { name: 'Waltz', bars: 64, couples: 'PPPNNN', patience: 3 };
    var MAX_CONN = 5, START_CONN = 3;
    var MISREAD_STEP = 0.10;          // Lead: an unprepared turn is misread with chance (5 - Connection) x 10%
    var CLEAN_BARS = 8;               // clean bars in a row for +1 Connection
    var CUE_BASE = 0.5, CUE_STEP = 0.1;   // Follow: a lead is clear with chance 50% + 10% x Connection
    var LEADER_SLIP = 0.12;           // Follow: your leader sometimes steers straight on without looking

    /* --- Helpers ----------------------------------------------------------- */

    function rnd(n) { return Math.floor(Math.random() * n); }
    function pick(a) { return a[rnd(a.length)]; }
    function shuffle(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = rnd(i + 1), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
    function clone(o) { return JSON.parse(JSON.stringify(o)); }
    function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
    var store = {
        get: function (k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
        set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
        del: function (k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
    };

    /* --- State ------------------------------------------------------------- */

    var G = { mode: 'title', log: [] };   // the whole game; everything but the log is saved at checkpoints
    var CP = null;                        // the checkpoint: G at the start of the current stage
    var D = null;                         // the dance floor, while dancing

    var E = {};                           // the API the world uses
    var W = MAKE_WORLD(E);
    var ITEMS = W.ITEMS, ROOMS = W.ROOMS, STAGES = W.STAGES;
    Object.keys(ROOMS).forEach(function (k) { ROOMS[k].id = k; });

    function room() { return ROOMS[G.room]; }
    function stage() { return STAGES[G.stage]; }
    function say(text, cls) {
        G.log.push({ t: String(text), c: cls || '' });
        if (G.log.length > LOG_MAX) G.log.splice(0, G.log.length - LOG_MAX);
    }
    function flag(k, v) { if (arguments.length > 1) G.flags[k] = v; return G.flags[k]; }
    function has(id) { return G.inv.indexOf(id) >= 0 || G.worn.indexOf(id) >= 0; }
    function wearing(id) { return G.worn.indexOf(id) >= 0; }
    function lit() { return G.light && G.battery > 0 && has('phone'); }
    function dark() { return room().light === 'dark' && !lit(); }
    function itemsHere(id) { return G.items[id || G.room] || (G.items[id || G.room] = []); }
    function itemName(id) { return ITEMS[id].name; }
    function give(id, quiet) { if (!has(id)) G.inv.push(id); if (!quiet) say('You take ' + itemName(id) + '.'); }
    function lose(id) {
        var i = G.inv.indexOf(id); if (i >= 0) G.inv.splice(i, 1);
        i = G.worn.indexOf(id); if (i >= 0) G.worn.splice(i, 1);
    }
    function place(roomId, id) { itemsHere(roomId).push(id); }
    function putIn(boxKey, ids) { G.cont[boxKey] = (G.cont[boxKey] || []).concat(ids); }
    function list(ids) {
        var n = ids.map(itemName);
        if (n.length <= 1) return n.join('');
        return n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1];
    }

    /* --- Presentability --------------------------------------------------- */

    function pres() {
        var p = 0;
        G.worn.forEach(function (id) { if (ITEMS[id].wear) p += ITEMS[id].wear.pts; });
        Object.keys(ITEMS).forEach(function (id) { if (ITEMS[id].use && G.flags['used_' + id]) p += ITEMS[id].use.pts; });
        if (G.flags.polished && wearing('shoes')) p += 1;
        return p;
    }

    // The honest mirror: how you look, and a hint at what is missing.
    function mirror() {
        var p = pres(), s;
        if (p < 2) s = 'You look like you just crawled out of a CS lab at 4am. Which, to be fair, you did.';
        else if (p < PRES_NEEDED) s = 'Almost. Something is still missing.';
        else if (p < 7) s = 'You look presentable. Good enough to ask someone to dance.';
        else s = 'You look wonderful. Honestly.';
        var miss = [];
        if (wearing('dirty_shirt')) miss.push('That dirty shirt has to go.');
        if (!wearing('shoes')) miss.push('Your feet are still in sneakers.');
        return 'You look at yourself. ' + s + (miss.length ? ' ' + miss.join(' ') : '');
    }

    /* --- Movement and rooms ------------------------------------------------ */

    var DIR_NAMES = { n: 'north', s: 'south', e: 'east', w: 'west', up: 'up', down: 'down', out: 'out' };

    function exitsLine(r) {
        var ex = Object.keys(r.exits || {}).map(function (k) { return DIR_NAMES[k]; });
        var st = Object.keys(r.stairs || {});
        var s = ex.length ? 'Exits: ' + ex.join(', ') : '';
        if (st.length) s += (s ? ' · ' : '') + 'stairs ' + st.join(' and ');
        if (r.note) s += (s ? ' · ' : '') + r.note;
        return s;
    }

    function describe() {
        var r = room();
        say(r.name, 'room');
        if (dark()) say(r.dark || 'It is almost pitch black. You can\'t make out much.');
        else say(typeof r.desc === 'function' ? r.desc() : r.desc);
        var its = itemsHere();
        if (its.length) {
            if (dark() && !G.felt[G.room]) say('Something is on the floor, but it\'s too dark to tell what. (Feel around, or use a light.)');
            else say('You see ' + list(its) + '.');
        }
        var ex = exitsLine(r);
        if (ex) say(ex, 'exits');
    }

    function go(id) {
        G.room = id;
        G.seen[id] = true;
        describe();
        if (room().enter) room().enter();
        trigger();
    }

    function run(target) {
        if (typeof target === 'function') target();
        else go(target);
    }

    function move(dir) {
        var r = room();
        if ((dir === 'up' || dir === 'down') && r.stairs && r.stairs[dir]) return run(r.stairs[dir]);
        if (r.exits && r.exits[dir]) return run(r.exits[dir]);
        if (dir === 'up' || dir === 'down') say('There are no stairs here.');
        else say('You can\'t go that way.');
    }

    /* --- Side quests and evacuations -------------------------------------- */

    function trigger() {
        var q = G.q;
        if (!q || q.pending || G.st < 2 || G.evac) return;
        var defs = stage().quests;
        for (var i = 0; i < q.list.length; i++) {
            var it = q.list[i], def = defs[it.id];
            if (it.done || it.room !== G.room || (def.can && !def.can())) continue;
            it.done = true;
            q.pending = it.id;
            say(typeof def.prompt === 'function' ? def.prompt() : def.prompt, 'quest');
            return;
        }
    }

    function answerQuest(c) {
        var def = stage().quests[G.q.pending];
        var ok = typeof def.ok === 'function' ? def.ok(c) : def.ok.test(c.n);
        if (!ok) { fail(def.lose); return; }
        G.q.pending = null;
        say(typeof def.win === 'function' ? def.win() : def.win, 'good');
        if (def.after) def.after();
    }

    // Leave the building: wait outside until the all-clear, then come back in
    // at the main entrance. You keep everything you carry.
    function evac(o) {
        G.evac = { left: o.turns, back: o.back, clear: o.clear, guard: o.guard };
        go(o.outside);
    }
    function evacReturn() {
        if (!G.evac) return false;
        if (G.evac.left > 0) { say(G.evac.guard); return true; }
        var back = G.evac.back;
        G.evac = null;
        say('You head back inside with everyone else.');
        go(back);
        return true;
    }

    /* --- Stages, checkpoints, saving -------------------------------------- */

    function freshState(role, nights) {
        var g = { mode: 'if', role: role, stage: 0, room: null, turn: 0, st: 0, nights: nights || 1,
                  inv: ['phone'], worn: ['dirty_shirt'], items: {}, cont: {}, opened: {}, felt: {}, seen: {}, flags: {},
                  fatigue: 0, battery: START_BATTERY, light: false, hint: null, q: null, evac: null, card: null, log: [] };
        // Scatter this role's ballroom gear over stages 1 to 3.
        var used = {};
        W.GEAR[role].forEach(function (gear) {
            var spots = [];
            gear.stages.forEach(function (s) { W.SPOTS[s].forEach(function (sp) { if (!used[sp]) spots.push(sp); }); });
            var sp = pick(spots);
            used[sp] = true;
            if (sp.indexOf(':') >= 0) g.cont[sp] = (g.cont[sp] || []).concat([gear.id]);
            else (g.items[sp] = g.items[sp] || []).push(gear.id);
        });
        return g;
    }

    function card(title, body, btn, next, arg) {
        G.mode = 'card';
        G.card = { title: title, body: body, btn: btn, next: next, arg: arg };
    }

    function newGame(role, nights) {
        G = freshState(role, nights);
        store.set('afterhours-role', role);
        introCard(1);
    }

    function introCard(n, lead) {
        var S = STAGES[n];
        card(n + ' · ' + S.name, (lead ? lead + '\n\n' : '') + S.intro, n === 1 ? 'Begin' : 'Continue', 'stage', n);
    }

    function nextStage() { introCard(G.stage + 1); }

    function setupStage(n) {
        var S = STAGES[n];
        G.stage = n;
        G.st = 0;
        G.evac = null;
        G.hint = { lvl: 0, next: S.hintFirst || FIRST_HINT };
        if (S.setup) S.setup();
        var keys = shuffle(Object.keys(S.quests || {}));
        var k = S.questCount[0] + rnd(S.questCount[1] - S.questCount[0] + 1);
        G.q = { pending: null, list: keys.slice(0, k).map(function (id) { return { id: id, room: pick(S.quests[id].rooms), done: false }; }) };
        G.room = S.start;
        G.mode = 'if';
        G.card = null;
        checkpoint();
        G.log = [];
        say(S.name, 'title');
        go(S.start);
    }

    function checkpoint() {
        var log = G.log;
        G.log = [];
        CP = clone(G);
        G.log = log;
        store.set(SAVE_KEY, { cp: CP });
    }

    function restore() {
        G = clone(CP);
        G.mode = 'if';
        G.log = [];
        say(stage().name, 'title');
        say('You are back at the start of ' + stage().name + '.', 'warn');
        go(G.room);
    }

    function fail(reason) {
        card('Everything goes dark', reason + '\n\nYou find yourself back at the start of ' + stage().name + ', with only what you had when you got here.',
            'Try again', 'retry');
    }

    function underConstruction() {
        G.stage = 6;
        card('🚧 Under construction', 'The waltz ends. Your partner thanks you for the dance, and the chandeliers dim one by one.\n\n' +
            'The night isn\'t over, but this part of the dream hasn\'t been built yet. Come back later.', 'Back to the title', 'title');
        store.set(SAVE_KEY, { done: true, role: G.role });
    }

    /* --- World API ----------------------------------------------------------- */

    E.G = function () { return G; };
    E.say = say;
    E.go = go;
    E.room = room;
    E.fail = fail;
    E.give = give;
    E.has = has;
    E.lose = lose;
    E.wearing = wearing;
    E.flag = flag;
    E.st = function () { return G.st; };
    E.rnd = rnd;
    E.pick = pick;
    E.shuffle = shuffle;
    E.place = place;
    E.putIn = putIn;
    E.lit = lit;
    E.itemName = itemName;
    E.nextStage = nextStage;
    E.evac = evac;
    E.evacReturn = evacReturn;
    E.mirror = mirror;
    E.findInv = function (noun) { return findItem(noun, G.inv.concat(G.worn)); };
    E.askToDance = function (name, pron) {
        if (pres() < PRES_NEEDED) {
            var why = wearing('dirty_shirt') ? 'your dirty shirt' : !wearing('shoes') ? 'your sneakers' : 'your outfit';
            card('Not tonight', name + ' looks at ' + why + ', hesitates, and politely says no.\n\n' +
                'The music fades. The ballroom dissolves around you like sugar in tea. You wake up in your dorm. It\'s evening again, and you have to walk to Gates.',
                'Start the night over', 'night');
            return;
        }
        card('Shall we?', name + ' smiles. "I\'d love to."\n\nYou walk onto the floor together and take hold. The band starts a waltz.',
            'Start the waltz', 'dance', { name: name, pron: pron });
    };

    /* --- Parser -------------------------------------------------------------- */

    function norm(s) {
        s = ' ' + s.toLowerCase().replace(/[’']/g, '').replace(/á/g, 'a').replace(/[^a-z0-9?+ ]+/g, ' ') + ' ';
        for (var i = 0; i < 2; i++) s = s.replace(/ (the|a|an|some|please|my) /g, ' ');
        return s.replace(/\s+/g, ' ').trim();
    }

    var DIRW = { n: 'n', north: 'n', s: 's', south: 's', e: 'e', east: 'e', w: 'w', west: 'w',
                 u: 'up', up: 'up', upstairs: 'up', d: 'down', down: 'down', downstairs: 'down' };
    function parseDir(n) {
        var m = n.match(/^(?:(?:go|walk|run|head|move|climb|take|use|stairs?) )?(?:(?:stairs?|staircase|steps) )?(north|south|east|west|n|s|e|w|u|d|up|down|upstairs|downstairs)(?: (?:stairs?|staircase|stairwell|steps|flight))?$/);
        return m ? DIRW[m[1]] : null;
    }

    // Does `noun` name something called `names` ("a|b|c")?
    function matches(noun, names) {
        if (!noun) return false;
        var syns = names.split('|'), pn = ' ' + noun + ' ';
        for (var i = 0; i < syns.length; i++) if (syns[i] === noun || pn.indexOf(' ' + syns[i] + ' ') >= 0) return true;
        for (i = 0; i < syns.length; i++) if (noun.length >= 3 && (' ' + syns[i] + ' ').indexOf(pn) >= 0) return true;
        return false;
    }
    function findItem(noun, ids) {
        for (var i = 0; i < ids.length; i++) if (ITEMS[ids[i]].names.split('|').indexOf(noun) >= 0) return ids[i];
        for (i = 0; i < ids.length; i++) if (matches(noun, ITEMS[ids[i]].names)) return ids[i];
        return null;
    }

    // What does `noun` refer to here? Inventory first, then the room.
    function resolve(noun) {
        var id = findItem(noun, G.inv.concat(G.worn));
        if (id) return { kind: 'mine', id: id };
        var visible = dark() && !G.felt[G.room] ? [] : itemsHere();
        id = findItem(noun, visible);
        if (id) return { kind: 'here', id: id };
        var r = room(), k;
        for (k in (r.boxes || {})) if (matches(noun, r.boxes[k].names)) return { kind: 'box', key: G.room + ':' + k, def: r.boxes[k] };
        for (k in (r.people || {})) if (matches(noun, r.people[k].names)) return { kind: 'person', def: r.people[k] };
        for (k in (r.see || {})) if (matches(noun, k)) return { kind: 'see', text: r.see[k] };
        return null;
    }

    function selfLine() {
        return 'You\'re wearing ' + (G.worn.length ? list(G.worn) : 'nothing much') + '.' +
            (wearing('shoes') ? '' : ' On your feet: the same old sneakers.');
    }

    var HELP = 'Type commands in plain English. Some that work:\n' +
        '  look · examine (x) THING · read THING · inventory (i)\n' +
        '  go north / south / east / west (or n, s, e, w) · go up / down the stairs (or u, d)\n' +
        '  take THING · drop THING · open / search THING · wear THING · remove THING · use THING (on THING)\n' +
        '  press button · talk to SOMEONE · turn on flashlight · feel around · wait (z)\n' +
        'Most objects are just scenery. When something urgent happens, respond to it directly: anything else is a mistake. ' +
        'Up and down arrows recall earlier commands.';

    // One command. Returns true if it took a turn.
    function act(raw) {
        var n = norm(raw);
        if (!n) return false;
        var w = n.split(' '), c = { raw: raw, n: n, w: w };
        say(raw, 'cmd');

        if (/^(help|h|\?|commands|hint|hints)$/.test(n)) {
            say(G.q && G.q.pending ? 'Something needs your answer right now. Respond to it directly.' : HELP);
            return false;
        }
        if (G.q && G.q.pending) { answerQuest(c); return true; }
        if (/^(i|inv|inventory)$/.test(n)) {
            var carry = G.inv.filter(function (id) { return !wearing(id); });
            say('You\'re carrying ' + (carry.length ? list(carry) : 'nothing') + '. ' + selfLine());
            return false;
        }

        var r = room();
        if (r.act && r.act(c)) return true;
        if (stage().act && stage().act(c)) return true;
        if (G.evac && r.evacZone && /^(go in|go inside|enter|re ?enter|go back( in| inside)?|return|back inside|go indoors|come down|go down|head back|walk back|in)\b/.test(n)) {
            evacReturn();
            return true;
        }
        var dir = parseDir(n);
        if (dir) { move(dir); return true; }
        if (/^(out|go out|leave|exit|get out|step out)$/.test(n) && r.exits && r.exits.out) { run(r.exits.out); return true; }
        if (/^(climb|take|use|go)( (up|down))? (stairs?|staircase|steps)$/.test(n) || /^(stairs?|staircase)$/.test(n)) {
            say(r.stairs ? 'Up or down? ("go up the stairs" / "go down the stairs")' : 'There are no stairs here.');
            return false;
        }

        var m;
        if (/^(l|look|look around)$/.test(n)) { describe(); return true; }
        if (/^(z|wait|stay|rest here)$/.test(n)) { say('Time passes.'); return true; }
        if (/^(feel around|feel|search|grope|grope around|search room|search floor|look around carefully)$/.test(n)) { feel(); return true; }
        if (/^(x|examine|look at|look|inspect|check|study|read|watch|view) (me|myself|self|yourself|outfit|clothes|reflection)$/.test(n)) { say(selfLine()); return true; }
        if (/^((turn|switch) on (flashlight|light|phone|torch|phone light)|(flashlight|light|torch)( on)?|use (phone|flashlight|torch))$/.test(n)) { lightOn(true); return true; }
        if (/^((turn|switch) off (flashlight|light|phone|torch)|(flashlight|light|torch) off)$/.test(n)) { lightOn(false); return true; }
        if ((m = n.match(/^(?:open|search|look in|look inside|check inside|rummage through|rummage in|rummage|empty|unzip|dig through|dig in|go through) (.+)$/))) { openThing(m[1]); return true; }
        if ((m = n.match(/^(?:x|examine|look at|look|inspect|check|study|read|watch|view|describe) (.+)$/))) { examine(m[1]); return true; }
        if (/^(take|get|pick up|grab) (all|everything)$/.test(n)) { takeAll(); return true; }
        if ((m = n.match(/^(?:take|get|grab|pick up|pickup|pick|collect|steal) (.+?)(?: from .+)?$/))) { take(m[1]); return true; }
        if ((m = n.match(/^(?:drop|discard|throw away|throw|put down) (.+)$/))) { drop(m[1]); return true; }
        if ((m = n.match(/^(?:wear|put on|don|change into|dress in|equip|change to) (.+)$/))) { wear(m[1]); return true; }
        if ((m = n.match(/^(?:remove|take off|doff|unwear|strip off) (.+)$/))) { remove(m[1]); return true; }
        if ((m = n.match(/^(?:polish|brush|clean) (.+)$/))) { use('brush', m[1]); return true; }
        if ((m = n.match(/^(?:use|apply|spray) (.+?)(?: (?:on|with|in|at) (.+))?$/))) { use(m[1], m[2]); return true; }
        if ((m = n.match(/^(?:talk to|talk with|talk|speak to|speak with|chat with|chat|greet|say hello to|hello|hi)\s*(.*)$/))) { talk(m[1]); return true; }
        if (/^(press|push|hit) /.test(n)) { say('Nothing happens.'); return true; }
        if (/^(lie|lay|sleep|nap|go to sleep|fall asleep|close eyes|close my eyes)\b/.test(n)) { say('Not here. Not yet.'); return true; }
        if (/^(give|offer|hand|show|trade) /.test(n)) { say('Nobody here wants that.'); return true; }
        if (/^ask /.test(n)) { say('There\'s nobody here to ask.'); return true; }
        if (/^(go in|go inside|enter|go out|leave|exit|in)\b/.test(n)) { say('You can\'t do that here. Try a direction: north, south, east, west.'); return true; }
        if (/^(go|walk|run|head) /.test(n)) { say('Which way? North, south, east or west (or up and down the stairs).'); return false; }
        if (/^(jump|dance|sing|scream|shout|yell|cry|swear|laugh)\b/.test(n)) { say(pick(['Nobody sees. Probably.', 'Your voice comes back from somewhere far away.', 'You feel a little better.'])); return true; }
        say('I don\'t understand that. (Type "help" for commands.)');
        return false;
    }

    function feel() {
        var its = itemsHere();
        if (!dark()) { say(its.length ? 'You look around carefully. You see ' + list(its) + '.' : 'You search around, and find nothing useful.'); return; }
        G.felt[G.room] = true;
        say(its.length ? 'You feel around in the dark. Your hands find ' + list(its) + '.' : 'You feel around in the dark, and find nothing but dust.');
    }

    function lightOn(on) {
        if (!has('phone')) { say('You have no light.'); return; }
        if (on && G.battery <= 0) { say('Your phone is dead. (Find somewhere to charge it.)'); return; }
        G.light = on;
        say(on ? 'You turn on your phone\'s flashlight. Battery ' + G.battery + '%.' : 'You turn off the flashlight.');
        if (on && room().light === 'dark') describe();
    }

    function examine(noun) {
        var t = resolve(noun);
        if (!t) { say('You don\'t see any "' + noun + '" here.'); return; }
        if (t.kind === 'mine' || t.kind === 'here') {
            var d = ITEMS[t.id].desc;
            say(typeof d === 'function' ? d() : d);
            return;
        }
        if (dark()) { say('It\'s too dark to make that out.'); return; }
        if (t.kind === 'box') {
            say(t.def.desc + (G.opened[t.key] ? ' It\'s open.' : ' (You could open it.)'));
        } else if (t.kind === 'person') {
            say(t.def.desc);
        } else {
            say(typeof t.text === 'function' ? t.text() : t.text);
        }
    }

    function openThing(noun) {
        var t = resolve(noun);
        if (!t) { say('You don\'t see any "' + noun + '" here.'); return; }
        if (t.kind === 'see') { examine(noun); return; }
        if (t.kind !== 'box') { say(t.kind === 'person' ? 'That would be rude.' : 'You can\'t open that.'); return; }
        if (dark()) { say('You fumble in the dark, but you can\'t find how to open it.'); return; }
        var inside = G.cont[t.key] || [];
        if (G.opened[t.key] && !inside.length) { say('You have already been through it. Nothing else of use.'); return; }
        G.opened[t.key] = true;
        G.cont[t.key] = [];
        inside.forEach(function (id) { place(G.room, id); });
        say((t.def.open || 'You open it.') + ' ' + (inside.length ? 'Inside: ' + list(inside) + '.' : 'It\'s empty.'));
    }

    function take(noun) {
        var mine = findItem(noun, G.inv.concat(G.worn));
        if (mine && !findItem(noun, itemsHere())) { say('You already have ' + itemName(mine) + '.'); return; }
        if (dark() && !G.felt[G.room]) { say('It\'s too dark to find anything. Maybe feel around, or use a light.'); return; }
        var id = findItem(noun, itemsHere());
        if (!id) {
            var t = resolve(noun);
            say(t ? (t.kind === 'person' ? 'You can\'t take people with you.' : t.kind === 'box' ? 'Too big to carry. You could open it.' : 'That\'s not going anywhere.')
                : 'You don\'t see any "' + noun + '" here.');
            return;
        }
        var here = itemsHere();
        here.splice(here.indexOf(id), 1);
        give(id);
        if (ITEMS[id].gear) say('That could be useful for tonight.', 'good');
    }

    function takeAll() {
        if (dark() && !G.felt[G.room]) { say('It\'s too dark to find anything.'); return; }
        var here = itemsHere().slice();
        if (!here.length) { say('There\'s nothing here to take.'); return; }
        here.forEach(function (id) { itemsHere().splice(itemsHere().indexOf(id), 1); give(id, true); });
        say('You take ' + list(here) + '.');
    }

    function drop(noun) {
        var id = findItem(noun, G.inv.concat(G.worn));
        if (!id) { say('You don\'t have that.'); return; }
        if (id === 'phone') { say('You might need your phone.'); return; }
        lose(id);
        place(G.room, id);
        say('You drop ' + itemName(id) + '.');
    }

    function wear(noun) {
        var id = findItem(noun, G.inv.concat(G.worn));
        if (!id) { say('You don\'t have that.'); return; }
        var it = ITEMS[id];
        if (!it.wear) { if (it.use) use(noun); else say('You can\'t wear that.'); return; }
        if (wearing(id)) { say('You\'re already wearing it.'); return; }
        var extra = '';
        if (it.wear.top) {
            G.worn.filter(function (x) { return x !== id && ITEMS[x].wear && ITEMS[x].wear.top || x === 'dirty_shirt'; }).forEach(function (x) {
                G.worn.splice(G.worn.indexOf(x), 1);
                extra = ' You take off ' + itemName(x) + ' first.';
            });
        }
        if (id === 'dirty_shirt' && G.worn.some(function (x) { return ITEMS[x].wear && ITEMS[x].wear.top; })) { say('You\'re wearing something much nicer. Why would you?'); return; }
        G.worn.push(id);
        say('You put on ' + itemName(id) + '.' + extra + (id === 'shoes' ? ' Goodbye, sneakers.' : ''));
    }

    function remove(noun) {
        var id = findItem(noun, G.worn);
        if (!id) { say('You\'re not wearing that.'); return; }
        G.worn.splice(G.worn.indexOf(id), 1);
        say('You take off ' + itemName(id) + '.');
    }

    function use(noun, target) {
        if (/^(phone|flashlight|torch|light)$/.test(noun)) { lightOn(!G.light); return; }
        var id = findItem(noun, G.inv.concat(G.worn));
        if (!id) { say('You don\'t have that.'); return; }
        if (id === 'brush') {
            if (!has('shoes')) { say('You have nothing to brush. The brush is for dance shoes.'); return; }
            G.flags.polished = true;
            say('You brush the suede of your dance shoes until they look new.');
            return;
        }
        var it = ITEMS[id];
        if (it.use) {
            if (G.flags['used_' + id]) { say('You already did. Any more would be too much.'); return; }
            G.flags['used_' + id] = true;
            say(it.use.text);
            return;
        }
        if (it.wear) { wear(noun); return; }
        say(target ? 'That doesn\'t do anything.' : 'Use it on what?');
    }

    function talk(noun) {
        var r = room(), people = Object.keys(r.people || {});
        if (!people.length) { say('There\'s no one here to talk to.'); return; }
        var p = null;
        if (!noun) p = r.people[people[0]];
        else people.forEach(function (k) { if (!p && matches(noun, r.people[k].names)) p = r.people[k]; });
        if (!p) { say('You don\'t see them here.'); return; }
        say(typeof p.talk === 'function' ? p.talk() : p.talk);
    }

    /* --- Turns --------------------------------------------------------------- */

    function tick() {
        G.turn++;
        G.st++;
        var S = stage();
        if (S.fatigue) {
            G.fatigue++;
            if (G.fatigue > 80 && Math.random() < 0.07) say('Your eyelids droop. The floor tilts a little, then rights itself.', 'dim');
            else if (G.fatigue > 40 && Math.random() < 0.06) say('You yawn.', 'dim');
        }
        if (G.light) {
            G.battery--;
            if (G.battery <= 0) { G.battery = 0; G.light = false; say('Your phone dies. The flashlight goes out.', 'warn'); }
            else if (G.battery === 10) say('Your phone battery is at 10%.', 'warn');
        }
        if (G.evac && G.evac.left > 0) {
            G.evac.left--;
            if (G.evac.left === 0) say(G.evac.clear, 'warn');
        }
        if (S.tick) S.tick();
        if (G.mode !== 'if') return;
        if (G.st >= G.hint.next && G.hint.lvl < S.hints.length) {
            say('You have a sense that ' + S.hints[G.hint.lvl], 'sense');
            G.hint.lvl++;
            G.hint.next = G.st + (S.hintEvery || HINT_EVERY);
        }
    }

    function command(raw) {
        if (G.mode !== 'if') return;
        var stageBefore = G.stage, took = act(raw);
        if (took && G.mode === 'if' && G.stage === stageBefore) tick();
    }

    /* --- Card actions ----------------------------------------------------- */

    function advance() {
        var cd = G.card;
        if (G.mode !== 'card' || !cd) return;
        if (cd.next === 'stage') setupStage(cd.arg);
        else if (cd.next === 'retry') restore();
        else if (cd.next === 'night') newGame(G.role, (G.nights || 1) + 1);
        else if (cd.next === 'dance') startDance(cd.arg);
        else if (cd.next === 'social') { G.mode = 'if'; G.card = null; G.flags.glance = null; say('You catch your breath at the edge of the floor.', 'warn'); go('s_ball'); }
        else if (cd.next === 'won') underConstruction();
        else if (cd.next === 'title') { G = { mode: 'title', log: [] }; }
    }

    function continueSave() {
        var sv = store.get(SAVE_KEY, null);
        if (!sv) return false;
        if (sv.done) { G = { mode: 'card', role: sv.role, log: [], flags: {} }; underConstruction(); return true; }
        CP = sv.cp;
        G = clone(CP);
        G.mode = 'if';
        G.log = [];
        say(stage().name, 'title');
        say('You pick up where this stage began.', 'warn');
        go(G.room);
        return true;
    }

    /* --- The dance floor (trimmed from NashHack's heats) ------------------ */

    // A ring of floor around a roped-off centre. Line of dance runs
    // counterclockwise: left along the top, down the left side, right along
    // the bottom, up the right side.
    var HW = 27, HH = 11, RX0 = 5, RX1 = 21, RY0 = 4, RY1 = 6, CX = 13, CY = 5;
    var DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    var COUPLES = {
        P: { name: 'Pros', note: 'one tile every bar; they step aside when blocked' },
        N: { name: 'Newcomers', note: 'sometimes stop, sometimes drift sideways, even into you' }
    };

    function follower() { return G.role === 'follow'; }
    function lod(x, y) {
        if (y < RY0) return x < RX0 ? [0, 1] : [-1, 0];
        if (y > RY1) return x > RX1 ? [0, -1] : [1, 0];
        if (x < RX0) return [0, 1];
        return [0, -1];
    }
    function isWall(x, y) { return x <= 0 || y <= 0 || x >= HW - 1 || y >= HH - 1; }
    function isRope(x, y) { return x >= RX0 && x <= RX1 && y >= RY0 && y <= RY1; }
    function tiles(c) { return [[c.x, c.y], [c.x + c.d[0], c.y + c.d[1]]]; }
    function occupant(x, y, self) {
        if (isWall(x, y)) return 'wall';
        if (isRope(x, y)) return 'rope';
        var all = [D.me].concat(D.couples);
        for (var i = 0; i < all.length; i++) {
            if (all[i] === self) continue;
            var t = tiles(all[i]);
            if ((t[0][0] === x && t[0][1] === y) || (t[1][0] === x && t[1][1] === y)) return all[i];
        }
        return null;
    }
    function angle(x, y) { return Math.atan2(-(y - CY) / (HH / 2), (x - CX) / (HW / 2)); }
    function same(a, b) { return a === b || (!!a && !!b && a[0] === b[0] && a[1] === b[1]); }
    function dot(a, b) { return a[0] * b[0] + a[1] * b[1]; }

    function startDance(partner) {
        D = { partner: partner, me: { x: CX + 4, y: 2, d: [-1, 0] }, couples: [], bar: 0, lap: 0, patience: DANCE.patience,
              conn: START_CONN, prepared: true, leaderPrepared: true, muscle: false, clean: 0, msg: '' };
        D.ang = angle(D.me.x, D.me.y);
        var track = [];
        for (var y = 1; y < HH - 1; y++) for (var x = 1; x < HW - 1; x++) if (!isRope(x, y)) track.push([x, y]);
        DANCE.couples.split('').forEach(function (t) {
            for (var tries = 0; tries < 500; tries++) {
                var c = track[rnd(track.length)];
                var cand = { t: t, x: c[0], y: c[1], d: lod(c[0], c[1]) };
                var far = Math.abs(c[0] - D.me.x) + Math.abs(c[1] - D.me.y) >= 5, tt = tiles(cand);
                if (far && !occupant(tt[0][0], tt[0][1], cand) && !occupant(tt[1][0], tt[1][1], cand)) { D.couples.push(cand); break; }
            }
        });
        G.mode = 'dance';
        G.card = null;
        if (follower()) newCue();
        D.msg = 'The waltz begins. ' + (follower() ? 'Follow ' + partner.name : 'Lead ' + partner.name) + ' counterclockwise around the floor.';
    }

    function freeStep(d) {
        var me = D.me;
        if (d[0] === -me.d[0] && d[1] === -me.d[1]) return false;
        var nx = me.x + d[0], ny = me.y + d[1];
        return !occupant(nx, ny, me) && !occupant(nx + d[0], ny + d[1], me);
    }

    // Follow: what your partner decides to lead this bar.
    function leaderChoice() {
        var me = D.me;
        if (Math.random() < LEADER_SLIP) return me.d;
        var l = lod(me.x, me.y), l2 = lod(me.x + 2 * me.d[0], me.y + 2 * me.d[1]);
        var cands = [l2, l, me.d, [me.d[1], -me.d[0]], [-me.d[1], me.d[0]]].filter(function (d) { return dot(d, l) >= 0 || dot(d, l2) > 0; });
        for (var i = 0; i < cands.length; i++) {
            if (!freeStep(cands[i])) continue;
            if (!same(cands[i], me.d) && !D.leaderPrepared && Math.random() < 0.4) { D.leaderPrepared = true; return null; }
            D.leaderPrepared = false;
            return cands[i];
        }
        return null;
    }

    function newCue() {
        var dir = leaderChoice();
        var clear = Math.random() < clamp(CUE_BASE + CUE_STEP * D.conn, 0, 1);
        var cue = { dir: dir, options: [dir] };
        if (!clear) {
            var pool = DIRS.concat([null]).filter(function (d) { return !same(d, dir) && !(d && d[0] === -D.me.d[0] && d[1] === -D.me.d[1]); });
            cue.options = [dir, pool[rnd(pool.length)]];
            if (Math.random() < 0.5) cue.options.reverse();
        }
        D.cue = cue;
    }

    function bump(msg) {
        D.patience--;
        D.conn = Math.max(0, D.conn - 1);
        D.clean = 0;
        return msg + ' Patience −1.';
    }
    function whatName(o) { return o === 'wall' ? 'the wall' : o === 'rope' ? 'the rope' : 'a ' + COUPLES[o.t].name.toLowerCase().replace(/s$/, '') + ' couple'; }

    var ARROWS = { '1,0': '→', '-1,0': '←', '0,1': '↓', '0,-1': '↑' };
    function dirName(d) { return d ? ARROWS[d[0] + ',' + d[1]] : 'hold'; }

    // One bar. input is [dx, dy] for an arrow, or null for Hold.
    function bar(input) {
        var me = D.me, msgs = [], clean = true, before = D.patience, actual;
        if (follower()) {
            var led = D.cue.dir;
            if (same(input, led)) actual = led;
            else if (D.muscle && input) {
                D.muscle = false; D.conn = Math.max(0, D.conn - 1); clean = false; actual = input;
                msgs.push('You back-lead your partner. Connection −1.');
            } else {
                clean = false; actual = input;
                msgs.push('Misfollow: the lead was ' + dirName(led) + '.');
            }
        } else if (!input) {
            actual = null;
        } else {
            actual = input;
            if (!same(input, me.d)) {
                if (D.muscle) {
                    D.muscle = false; D.conn = Math.max(0, D.conn - 1); clean = false;
                    msgs.push('You muscle the turn through. Connection −1.');
                } else if (!D.prepared && Math.random() < (MAX_CONN - D.conn) * MISREAD_STEP) {
                    actual = me.d; clean = false;
                    msgs.push('Misread! Your partner kept going straight.');
                }
            }
        }

        if (!actual) {
            D.prepared = true;
            if (!follower()) msgs.push('You hold for a bar. Your partner is ready for a turn.');
        } else {
            D.prepared = false;
            if (actual[0] === -me.d[0] && actual[1] === -me.d[1]) {
                me.x += me.d[0]; me.y += me.d[1];
                me.d = [-me.d[0], -me.d[1]];
            } else {
                var nx = me.x + actual[0], ny = me.y + actual[1];
                var hitF = occupant(nx + actual[0], ny + actual[1], me), hitL = occupant(nx, ny, me);
                if (hitF) {
                    clean = false;
                    msgs.push(bump((follower() ? 'You back into ' : 'Your partner backs into ') + whatName(hitF) + '!'));
                } else if (hitL && typeof hitL === 'object') {
                    clean = false;
                    msgs.push(bump((follower() ? 'Your partner bumps into ' : 'You bump into ') + whatName(hitL) + '!'));
                } else if (hitL) {
                    clean = false;
                    msgs.push((follower() ? 'Your partner stops' : 'You stop') + ' just short of ' + whatName(hitL) + '.');
                } else {
                    me.x = nx; me.y = ny; me.d = actual;
                }
            }
            var l = lod(me.x, me.y);
            if (dot(me.d, l) < 0) msgs.push('You are facing against the line of dance.');
        }

        var a = angle(me.x, me.y), da = a - D.ang;
        if (da > Math.PI) da -= 2 * Math.PI;
        if (da < -Math.PI) da += 2 * Math.PI;
        D.ang = a;
        D.lap += da / (2 * Math.PI);

        D.couples.forEach(function (c) {
            if (c.t === 'N') {
                var r = Math.random();
                if (r < 0.25) return;
                if (r < 0.45) { drift(c, msgs); return; }
            }
            var d = lod(c.x, c.y), x1 = c.x + d[0], y1 = c.y + d[1];
            var o1 = occupant(x1, y1, c), o2 = occupant(x1 + d[0], y1 + d[1], c);
            if (!o1 && !o2) { c.x = x1; c.y = y1; c.d = d; return; }
            if (c.t === 'P') sidestep(c);
        });

        D.bar++;
        if (clean && D.patience === before) {
            D.clean++;
            if (D.clean >= CLEAN_BARS && D.conn < MAX_CONN) { D.conn++; D.clean = 0; msgs.push('Lovely dancing. Connection +1.'); }
        } else if (!clean) D.clean = 0;

        D.msg = msgs.join(' ');
        if (D.patience <= 0) return danceOver(false, 'That was one collision too many. ' + D.partner.name + ' thanks you, a little stiffly, and walks off the floor.');
        if (D.lap >= 1) return danceOver(true);
        if (D.bar >= DANCE.bars) return danceOver(false, 'The music ends before you make it around the floor. ' + D.partner.name + ' smiles politely and goes to find water.');
        if (follower()) newCue();
    }

    function drift(c, msgs) {
        var p = Math.random() < 0.5 ? [c.d[1], -c.d[0]] : [-c.d[1], c.d[0]];
        var t = tiles({ x: c.x + p[0], y: c.y + p[1], d: c.d });
        var o1 = occupant(t[0][0], t[0][1], c), o2 = occupant(t[1][0], t[1][1], c);
        if (o1 === D.me || o2 === D.me) { msgs.push(bump('A newcomer couple drifts into you!')); return; }
        if (!o1 && !o2) { c.x += p[0]; c.y += p[1]; }
    }

    function sidestep(c) {
        var p = [[c.d[1], -c.d[0]], [-c.d[1], c.d[0]]];
        if (Math.random() < 0.5) p.reverse();
        for (var i = 0; i < 2; i++) {
            var moved = { x: c.x + p[i][0], y: c.y + p[i][1], d: c.d }, t = tiles(moved);
            if (!occupant(t[0][0], t[0][1], c) && !occupant(t[1][0], t[1][1], c)) { c.x = moved.x; c.y = moved.y; return; }
        }
    }

    function danceOver(won, why) {
        if (won) {
            card('What a waltz', 'You make it all the way around the floor with ' + D.partner.name + ', and when the music ends, people near you actually clap.',
                'Continue', 'won');
        } else {
            card('The music stops', why + '\n\nYou\'re back at the edge of the ballroom. You can always ask someone else.', 'Back to the social', 'social');
        }
    }

    /* --- Node export ------------------------------------------------------- */

    if (typeof window === 'undefined') {
        module.exports = {
            newGame: newGame, advance: advance, command: command, state: function () { return G; }, dance: function () { return D; },
            bar: bar, pres: pres, W: W, setState: function (s) { G = s; }, freeStep: freeStep, lod: lod, startDance: startDance
        };
        return;
    }

    /* --- Rendering ------------------------------------------------------- */

    var root = document.getElementById('afterhours');
    if (!root) return;

    var history = [], hpos = 0, shownLog = 0, shownMode = null;

    function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
    function para(s) { return s.split('\n\n').map(function (p) { return '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>'; }).join(''); }
    function pips(n, max, on, off) { var s = ''; for (var i = 0; i < max; i++) s += i < n ? on : off; return s; }
    function youHTML() { return '<span class="nh-' + G.role + ' nh-you">@</span>'; }
    function partnerHTML() { return '<span class="nh-' + (follower() ? 'lead' : 'follow') + '">@</span>'; }

    function statusHTML() {
        var S = stage(), r = room();
        var h = '<div class="nh-status">';
        h += '<span>' + youHTML() + ' <b>' + W.ROLES[G.role].name + '</b></span>';
        h += '<span>Stage <b>' + G.stage + '/5</b> · <b>' + esc(S.name) + '</b></span>';
        h += '<span>' + esc(r.area || S.short) + ' · <b>' + esc(r.name) + '</b></span>';
        h += '<span>Turn <b>' + G.st + '</b></span>';
        if (S.fatigue) h += '<span>Tired <b>' + pips(Math.min(5, Math.floor(G.fatigue / 20)), 5, '●', '○') + '</b></span>';
        if (S.status) h += '<span>' + S.status() + '</span>';
        if (G.light) h += '<span>Light <b>on</b> (' + G.battery + '%)</span>';
        return h + '</div>';
    }

    function lineHTML(e) {
        return '<div class="ah-l' + (e.c ? ' ah-' + e.c : '') + '">' + (e.c === 'cmd' ? '&gt; ' : '') + esc(e.t).replace(/\n/g, '<br>') + '</div>';
    }

    function ifSkeleton() {
        root.innerHTML = '<div class="ah-status"></div>' +
            '<div class="ah-log" aria-live="polite"></div>' +
            '<form class="ah-form" autocomplete="off"><span class="ah-prompt">&gt;</span>' +
            '<input class="ah-input" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" ' +
            'aria-label="Command" placeholder="look, go north, take…"></form>' +
            '<div class="nh-help">Type "help" for commands. <a href="/afterhours/">How to play</a> · ' +
            '<button type="button" class="ah-link" data-act="newgame">New game</button></div>';
        shownLog = 0;
    }

    function renderIF() {
        if (shownMode !== 'if' || !root.querySelector('.ah-input')) ifSkeleton();
        root.querySelector('.ah-status').innerHTML = statusHTML();
        var logEl = root.querySelector('.ah-log');
        if (shownLog > G.log.length || G.logReset) { logEl.innerHTML = ''; shownLog = 0; G.logReset = false; }
        var h = '';
        for (var i = shownLog; i < G.log.length; i++) h += lineHTML(G.log[i]);
        if (h) logEl.insertAdjacentHTML('beforeend', h);
        shownLog = G.log.length;
        while (logEl.children.length > LOG_MAX) logEl.removeChild(logEl.firstChild);
        logEl.scrollTop = logEl.scrollHeight;
    }

    function cardHTML(title, body, btn) {
        return '<div class="nh-card"><div class="nh-big">' + esc(title) + '</div><div class="ah-body">' + para(body) + '</div>' +
            '<button type="button" data-act="next">' + esc(btn) + '</button>' +
            '<div class="nh-help">or press Enter · <a href="/afterhours/">how to play</a></div></div>';
    }

    function titleHTML() {
        var sv = store.get(SAVE_KEY, null), h = '<div class="nh-card"><div class="nh-big">After Hours</div>' +
            '<div class="ah-body"><p>A text adventure through a campus that has gone strange in the night.</p></div>';
        if (sv && (sv.cp || sv.done)) {
            var where = sv.done ? 'under construction' : 'stage ' + sv.cp.stage + ' · ' + STAGES[sv.cp.stage].name;
            h += '<p><button type="button" data-act="continue">Continue (' + esc(where) + ')</button></p>';
        }
      h += '<p><b>Start a new night. Choose your role:</b></p><div class="nh-roles">' +
        Object.keys(W.ROLES).map(function (k, i) {
          return '<button type="button" class="nh-role" data-act="role" data-role="' + k + '">' +
            '<span class="nh-role-name"><span class="nh-' + k + '">@</span> ' + (i + 1) + ' · ' + W.ROLES[k].name + '</span>' +
            '<span class="nh-role-blurb">' + esc(W.ROLES[k].blurb) + '</span></button>';
        }).join('') + '</div>' +
        '<div class="nh-help">Press 1 or 2' + (sv ? ', or Enter to continue' : '') + ' · <a href="/afterhours/">how to play</a>';
        return h;
    }

    function pad(extra) {
        return '<div class="nh-pad">' +
            '<button type="button" data-act="dir" data-dx="0" data-dy="-1" aria-label="Up">↑</button>' +
            '<button type="button" data-act="dir" data-dx="-1" data-dy="0" aria-label="Left">←</button>' +
            '<button type="button" data-act="dir" data-dx="0" data-dy="1" aria-label="Down">↓</button>' +
            '<button type="button" data-act="dir" data-dx="1" data-dy="0" aria-label="Right">→</button>' +
            (extra || '') + '</div>';
    }

    function danceCell(x, y) {
        var t = tiles(D.me);
        if (x === t[0][0] && y === t[0][1]) return follower() ? partnerHTML() : youHTML();
        if (x === t[1][0] && y === t[1][1]) return follower() ? youHTML() : partnerHTML();
        for (var i = 0; i < D.couples.length; i++) {
            var c = D.couples[i], ct = tiles(c);
            if (x === ct[0][0] && y === ct[0][1]) return '<span class="nh-c nh-c-' + c.t + '">' + c.t + '</span>';
            if (x === ct[1][0] && y === ct[1][1]) return '<span class="nh-c nh-c-' + c.t + '">' + c.t.toLowerCase() + '</span>';
        }
        if (isWall(x, y)) return '<span class="nh-w">#</span>';
        if (isRope(x, y)) {
            var ch = ' ';
            if ((x === RX0 || x === RX1) && (y === RY0 || y === RY1)) ch = '+';
            else if (y === RY0) ch = '&lt;';
            else if (y === RY1) ch = '&gt;';
            else if (x === RX0) ch = 'v';
            else if (x === RX1) ch = '^';
            return '<span class="nh-rope">' + ch + '</span>';
        }
        return '<span class="nh-f">.</span>';
    }

    function danceHTML() {
        var rows = [];
        for (var y = 0; y < HH; y++) {
            var row = '';
            for (var x = 0; x < HW; x++) row += danceCell(x, y);
            rows.push(row);
        }
        var h = '<div class="nh-status">' +
            '<span>' + youHTML() + ' <b>' + W.ROLES[G.role].name + '</b> with <b>' + esc(D.partner.name) + '</b></span>' +
            '<span>Bar <b>' + D.bar + '/' + DANCE.bars + '</b></span>' +
            '<span>Lap <b>' + Math.round(100 * clamp(D.lap, 0, 1)) + '%</b></span>' +
            '<span title="Collisions left before your partner has had enough">Patience <b class="nh-heart">' + pips(D.patience, DANCE.patience, '♥', '♡') + '</b></span>' +
            '<span>Connection <b>' + pips(D.conn, MAX_CONN, '●', '○') + '</b></span>' +
            (follower() ? '' : '<span>' + (D.prepared ? '<b>Prepared</b>' : 'Not prepared') + '</span>') +
            (D.muscle ? '<span><b class="nh-neg-t">' + (follower() ? 'Back-lead' : 'Muscle') + ' armed</b></span>' : '') + '</div>';
        if (follower()) {
            var o = D.cue.options;
            h += '<div class="nh-cue">' + esc(D.partner.name) + ' leads: ' + (o.length === 1 ? '<b>' + dirName(o[0]) + '</b>'
                : '<b>' + dirName(o[0]) + '</b> or <b>' + dirName(o[1]) + '</b>? <span class="nh-small">(unclear lead)</span>') + '</div>';
        }
        h += '<pre class="nh-map" aria-label="Dance floor">' + rows.join('\n') + '</pre>';
        h += '<div class="nh-help"><span class="nh-lead">@</span> leader · <span class="nh-follow">@</span> follower (in front, backing up blind) · underlined is you · ' +
            'the rope shows the line of dance (counterclockwise) · <span class="nh-c nh-c-P">Pp</span> pros · <span class="nh-c nh-c-N">Nn</span> newcomers. ' +
            'Make one lap in ' + DANCE.bars + ' bars. Every collision costs a heart.</div>';
        h += pad('<button type="button" data-act="hold">Space · Hold</button>' +
            '<button type="button" data-act="muscle"' + (D.muscle ? ' class="nh-on"' : '') + '>M · ' + (follower() ? 'Back-lead' : 'Muscle') + '</button>');
        h += '<div class="nh-log" aria-live="polite">' + (D.msg ? esc(D.msg) : '&nbsp;') + '</div>';
        return h;
    }

    function danceIntroHTML(cd) {
        var how = follower()
            ? '<li>Each bar, ' + esc(cd.arg.name) + ' leads a direction (or a hold). Answer with the same arrow, or Space for a hold.</li>' +
              '<li>Some leads are unclear and show two options. Answering wrong is a misfollow: the couple goes your way.</li>' +
              '<li>Your partner sometimes steers straight on without looking. <b>Back-lead</b> (M, then an arrow) takes over for a bar, at −1 Connection.</li>'
            : '<li>Arrows (or WASD) lead a direction. Your partner is in front of you, backing up, and can’t see.</li>' +
              '<li>An unprepared turn can be misread. <b>Hold</b> (Space) prepares the next turn; <b>Muscle</b> (M) forces it, at −1 Connection.</li>';
        return '<div class="nh-card"><div class="nh-big">' + esc(cd.title) + '</div><div class="ah-body">' + para(cd.body) + '</div>' +
            '<ul class="nh-list"><li>Travel one lap <b>counterclockwise</b> (the line of dance) within ' + DANCE.bars + ' bars.</li>' + how +
            '<li>You have <b>' + DANCE.patience + ' hearts</b>. Bumping into another couple, or your follower backing into anything, costs one.</li>' +
            '<li>Pros keep moving and step aside. Newcomers stop and drift, sometimes into you.</li></ul>' +
            '<button type="button" data-act="next">' + esc(cd.btn) + '</button><div class="nh-help">or press Enter</div></div>';
    }

    function render() {
        var hadFocus = root.contains(document.activeElement);
        var inputFocus = document.activeElement && document.activeElement.classList.contains('ah-input');
        if (G.mode === 'if') {
            renderIF();
            if (inputFocus || (hadFocus && shownMode !== 'if')) root.querySelector('.ah-input').focus({ preventScroll: true });
        } else {
            if (G.mode === 'title') root.innerHTML = titleHTML();
            else if (G.mode === 'card') root.innerHTML = G.card.next === 'dance' ? danceIntroHTML(G.card) : cardHTML(G.card.title, G.card.body, G.card.btn);
            else if (G.mode === 'dance') root.innerHTML = danceHTML();
            if (hadFocus && !root.contains(document.activeElement)) root.focus({ preventScroll: true });
        }
        shownMode = G.mode;
    }

    function newGameConfirm() {
        if (window.confirm('Start a new night? Your current progress will be lost.')) { store.del(SAVE_KEY); G = { mode: 'title', log: [] }; render(); }
    }

    root.addEventListener('submit', function (e) {
        e.preventDefault();
        var input = root.querySelector('.ah-input');
        var v = input.value.trim();
        input.value = '';
        if (!v) return;
        history.push(v);
        if (history.length > 50) history.shift();
        hpos = history.length;
        command(v);
        render();
    });

    root.addEventListener('click', function (e) {
        var b = e.target.closest('button[data-act]');
        if (!b) {
            // Clicking the text panel focuses the command line, unless you're selecting text.
            if (G.mode === 'if' && !e.target.closest('a') && !String(window.getSelection())) root.querySelector('.ah-input').focus({ preventScroll: true });
            return;
        }
        var a = b.getAttribute('data-act');
        if (a === 'next') advance();
        else if (a === 'role' && G.mode === 'title') newGame(b.getAttribute('data-role'));
        else if (a === 'continue' && G.mode === 'title') continueSave();
        else if (a === 'newgame') { newGameConfirm(); return; }
        else if (a === 'dir' && G.mode === 'dance') bar([+b.getAttribute('data-dx'), +b.getAttribute('data-dy')]);
        else if (a === 'hold' && G.mode === 'dance') bar(null);
        else if (a === 'muscle' && G.mode === 'dance') D.muscle = !D.muscle;
        render();
    });

    var KEYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
                 a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1], h: [-1, 0], l: [1, 0], k: [0, -1], j: [0, 1] };

    root.addEventListener('keydown', function (e) {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        var k = e.key.length === 1 ? e.key.toLowerCase() : e.key, handled = true;
        if (e.target.classList && e.target.classList.contains('ah-input')) {
            // Command history on the up/down arrows.
            if (k === 'ArrowUp' && history.length) { hpos = Math.max(0, hpos - 1); e.target.value = history[hpos]; e.preventDefault(); }
            else if (k === 'ArrowDown' && history.length) { hpos = Math.min(history.length, hpos + 1); e.target.value = history[hpos] || ''; e.preventDefault(); }
            return;
        }
        if (G.mode === 'dance' && KEYS[k]) bar(KEYS[k]);
        else if (G.mode === 'dance' && (k === ' ' || k === '.')) bar(null);
        else if (G.mode === 'dance' && k === 'm') D.muscle = !D.muscle;
        else if (G.mode === 'title' && (k === '1' || k === '2')) newGame(k === '1' ? 'lead' : 'follow');
        else if (G.mode === 'title' && k === 'Enter') { if (!continueSave()) handled = false; }
        else if (G.mode === 'card' && (k === 'Enter' || k === ' ')) advance();
        else handled = false;
        if (handled) { e.preventDefault(); render(); }
    });

    render();
})();
