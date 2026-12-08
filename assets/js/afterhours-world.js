/* After Hours: the world. Items, rooms, stages and side quests.

   The engine (parser, saving, the dance floor, rendering) lives in
   afterhours.js and calls AH_WORLD(E) once, passing its API E. Handlers here
   run later, during play, so they can use E freely.

   A room:
     name, area        shown in the status line
     light             'lit' | 'dim' | 'dark' (dark rooms need the phone flashlight)
     desc, dark        description (string or function), and what you see in the dark
     exits             { n|s|e|w: roomId | function }   (function = custom handling)
     stairs            { up|down: roomId | function }
     see               { 'name|synonym': text | function }   scenery to examine
     boxes             { id: { names, desc, open } }   containers; contents live in game state
     people            { id: { names, desc, talk } }
     act(c)            custom commands; return true if handled
     enter()           runs after the room is described
     evacZone          true for the outdoor spots you wait in during an evacuation

   Adding a stage: add its rooms and an entry in STAGES. */
var AH_WORLD = function (E) {
    'use strict';

    function is(c, re) { return re.test(c.n); }
    function says(text) { return function () { E.say(text); }; }
    // Once the Merchant has valued a thing, examining it reminds you of its shine.
    function trinket(id, text) {
        return function () { return text + ((E.flag('valued') || {})[id] ? ' (The Merchant said: ' + SHINE[VALUES[id] || 0] + ' shine.)' : ''); };
    }

    /* --- Items ------------------------------------------------------------ */

    var ITEMS = {
        phone: { name: 'your phone', names: 'phone|cellphone|cell phone|flashlight|torch',
                 desc: function () {
                     return 'Your phone. Battery ' + E.G().battery + '%. No signal. The clock reads 3:33 and never changes. ' +
                         'It has a flashlight ("turn on flashlight").';
                 } },
        dirty_shirt: { name: 'a dirty shirt', names: 'dirty shirt|t shirt|tshirt|tee|shirt',
                       desc: 'A T-shirt you have worn for, honestly, too long. The coffee stain is shaped like a phase diagram.',
                       wear: { pts: -2 } },

        // Stage 2
        keycard: { name: 'a keycard', names: 'keycard|key card|card',
                   desc: 'A white keycard. The photo is faded, but it looks a lot like you. On the back: "WEAN 6".' },
        glove: { name: 'a single glove', names: 'single glove|glove', desc: 'One glove. Its partner is somewhere else, forever.' },
        calculator: { name: 'a TI-84', names: 'ti 84|ti84|graphing calculator|calculator',
                      desc: 'A graphing calculator. Someone left 0.7734 on the screen. Upside down it says hELLO.' },
        exams: { name: 'a stack of graded exams', names: 'stack of graded exams|graded exams|exams|stack',
                 desc: 'Graded exams. Every single one got exactly 50%.' },
        chalk: { name: 'a piece of chalk', names: 'piece of chalk|chalk', desc: 'Good chalk. The smooth kind that people hoard.' },

        // Stage 3: trinkets the Merchant trades for
        shell: { name: 'a spiral shell', names: 'spiral shell|shell|seashell', desc: trinket('shell', 'A spiral shell. The spiral is logarithmic, of course.') },
        glass: { name: 'a piece of sea glass', names: 'piece of sea glass|sea glass|glass', desc: trinket('glass', 'Sea glass, worn smooth, the green of an old bottle.') },
        watch: { name: 'a broken watch', names: 'broken watch|watch', desc: trinket('watch', 'A pocket watch whose hands turn backwards, slowly.') },
        compass: { name: 'a brass compass', names: 'brass compass|compass', desc: trinket('compass', 'A brass compass. The needle points at you, wherever you stand.') },
        starlight: { name: 'a jar of starlight', names: 'jar of starlight|starlight|jar', desc: trinket('starlight', 'A jam jar full of slow, silver light. It is warm.') },
        ticket: { name: 'a ferry ticket', names: 'ferry ticket|ticket', desc: 'A paper ferry ticket. "ONE PASSAGE. THE HOTEL. SAILS AT HIGH WATER."' },

        // Stage 4
        notebook: { name: 'a hotel notebook', names: 'hotel notebook|notebook|notes',
                    desc: function () {
                        var notes = E.flag('notes') || [];
                        return 'A little notebook with the hotel crest. Inside, in your handwriting:\n' + notes.join('\n');
                    } },
        bkey: { name: 'the ballroom key', names: 'ballroom key|brass key|key', desc: 'A heavy brass key with a tag: "BALLROOM".' },

        // Ballroom gear. wear.pts / use.pts count towards how presentable you are.
        shoes: { name: 'a pair of dance shoes', names: 'pair of dance shoes|dance shoes|shoes', gear: true,
                 desc: 'Proper dance shoes, suede soles. Exactly your size, which is suspicious.', wear: { pts: 2 } },
        dress_shirt: { name: 'a dress shirt', names: 'dress shirt|white shirt|button down|button up', gear: true,
                       desc: 'A crisp white dress shirt, still folded, in your size.', wear: { pts: 2, top: true } },
        jacket: { name: 'a suit jacket', names: 'suit jacket|jacket|blazer|suit', gear: true,
                  desc: 'A dark suit jacket. It fits like it was made for you.', wear: { pts: 1 } },
        tie: { name: 'a tie', names: 'tie|necktie|bow tie', gear: true, desc: 'A dark red tie. Silk.', wear: { pts: 1 } },
        dress: { name: 'a dress', names: 'ballroom dress|dress|gown', gear: true,
                 desc: 'A dress that moves like water when you hold it up. In your size.', wear: { pts: 2, top: true } },
        shawl: { name: 'a silk shawl', names: 'silk shawl|shawl|wrap', gear: true, desc: 'A silk shawl the colour of the two moons.', wear: { pts: 1 } },
        pins: { name: 'some hair pins', names: 'hair pins|hairpins|pins|bobby pins', gear: true,
                desc: 'Hair pins with tiny pearls. Use them to fix your hair.', use: { pts: 1, text: 'You pin your hair up. Much better.' } },
        gel: { name: 'a tub of hair gel', names: 'tub of hair gel|hair gel|gel', gear: true,
               desc: 'Hair gel. Strong hold.', use: { pts: 1, text: 'You fix your hair. It stays fixed.' } },
        deodorant: { name: 'a deodorant', names: 'deodorant|deo', gear: true,
                     desc: 'Deodorant. After a night like this, you need it.', use: { pts: 1, text: 'You use the deodorant. A significant improvement.' } },
        brush: { name: 'a shoe brush', names: 'shoe brush|brush', gear: true,
                 desc: 'A shoe brush with brass bristles, for suede dance shoes. "Use brush on shoes."' },
        flower: { name: 'a paper flower', names: 'paper flower|flower|boutonniere|corsage', gear: true,
                  desc: 'A folded paper flower. You can wear it.', wear: { pts: 1 } }
    };

    // Where gear can appear: "room" (on the floor) or "room:box" (inside a container).
    var SPOTS = {
        1: ['g3C:fridge', 'g6Lab:cabinet', 'g7K:cupboard', 'g8R:armchair', 'g9U:sofa', 'g4N'],
        2: ['xd:locker', 'xv:tray', 'y6:toolbox', 'y4', 'ya:drawer'],
        3: ['t_inn:wardrobe', 't_alley', 't_boathouse:chest']
    };
    // Which gear each role finds lying around, and in which stages. Shoes come
    // from the Merchant (stage 3), the jacket or shawl from your hotel room
    // (stage 4) and flowers from side quests.
    var GEAR = {
        lead: [{ id: 'dress_shirt', stages: [1, 2] }, { id: 'tie', stages: [1, 2] }, { id: 'gel', stages: [1, 2, 3] },
               { id: 'deodorant', stages: [1, 2, 3] }, { id: 'brush', stages: [1, 2, 3] }],
        follow: [{ id: 'dress', stages: [1, 2] }, { id: 'pins', stages: [1, 2, 3] },
                 { id: 'deodorant', stages: [1, 2, 3] }, { id: 'brush', stages: [1, 2, 3] }]
    };

    /* --- Stage 1: Gates --------------------------------------------------- */

    var ELEVATOR_LINES = [
        'Somewhere above you, cables creak.',
        'For a moment you hear someone breathing in the car with you. Then you don\'t.',
        'The car hums a note you almost recognise.',
        'The light in the car goes out, then comes back.'
    ];

    function gatesElevator(c) {
        if (!is(c, /\b(button|elevator|lift)\b/) || !is(c, /^(press|push|hit|call|take|use|ride|enter|get|step|go|board|summon)\b/)) return false;
        var cur = E.room().floor, dest;
        do { dest = 3 + E.rnd(7); } while (dest === cur);
        var flick = [];
        for (var i = 0; i < 3; i++) flick.push(3 + E.rnd(7));
        E.say('You step in. The doors close. The floor display flickers: ' + flick.join('… ') + '… ' + dest + '. ' +
            (Math.random() < 0.35 ? E.pick(ELEVATOR_LINES) + ' ' : '') + 'The doors open.');
        E.go('g' + dest + 'L');
        return true;
    }

    var ELEVATOR_SEE = {
        'elevator|lift|doors|elevator doors': 'The same elevator you have taken a hundred times. One call button, glowing faintly. ' +
            'You have never wondered which floor it would choose. Until now.',
        'button|call button': 'A single call button. It glows like it is waiting for you.',
        'display|floor display|indicator': 'The floor display shows a number that keeps changing.'
    };

    function gLobby(f, desc, exits, extraSee) {
        var see = {};
        Object.keys(ELEVATOR_SEE).forEach(function (k) { see[k] = ELEVATOR_SEE[k]; });
        Object.keys(extraSee || {}).forEach(function (k) { see[k] = extraSee[k]; });
        return { name: 'Elevator lobby', area: 'Gates ' + f + 'F', floor: f, light: 'dim',
                 desc: desc, exits: exits, see: see, act: gatesElevator };
    }

    function gLanding(f, jammed, backDir, backTo) {
        var exits = {};
        exits[backDir] = jammed ? says('The door to floor ' + f + ' is jammed from this side too. It won\'t budge.') : backTo;
        return {
            name: 'Stairwell, ' + f + 'F', area: 'Gates stairs', floor: f, light: 'dim',
            desc: 'A concrete stairwell landing with a big painted ' + f + ' on the wall. The stairs go up and down into darkness.' +
                (jammed ? ' The door back onto the floor is jammed.' : ''),
            exits: exits,
            stairs: {
                up: f < 9 ? 'g' + (f + 1) + 'S' : says('The stairs end at a roof hatch, chained shut.'),
                down: f > 3 ? 'g' + (f - 1) + 'S' : says('Below 3, the stairwell is full of still, black water. You decide not to.')
            },
            see: { 'number|wall|painted number': 'A big ' + f + ', painted by someone in a hurry.',
                   'stairs|stair|steps|stairwell': 'Grey concrete steps. Each one is slightly taller than the last, or it feels that way.' }
        };
    }

    function jammed(what) { return says('The stairwell door is jammed. It won\'t budge.' + (what || '')); }

    var ROOMS = {
        g3L: gLobby(3, 'The elevator doors glow faintly. To the west, the café is a cave of stacked chairs. A stairwell door stands east, slightly open.',
            { w: 'g3C', e: 'g3S' }),
        g3C: { name: 'Café', area: 'Gates 3F', light: 'dark',
               dark: 'You can make out chairs stacked on tables, and something humming behind the counter.',
               desc: 'The café is closed and wrong: chairs stacked on tables like a barricade, the menu board blank, a fridge humming behind the counter.',
               exits: { e: 'g3L' },
               see: { 'chairs|tables|barricade': 'Chairs on tables, legs in the air, like dead insects.',
                      'menu|menu board|board': 'Every item on the menu reads: "COFFEE · ∞".',
                      'counter': 'Sticky. Nobody has wiped it in a while. Or ever.' },
               boxes: { fridge: { names: 'fridge|refrigerator', desc: 'A drinks fridge, humming.', open: 'You open the fridge. Cold light spills out.' } } },
        g3S: gLanding(3, false, 'w', 'g3L'),

        g4H: { name: '4th floor hallway', area: 'Gates 4F', light: 'dim',
               desc: 'Your usual hallway, except the lights are mostly dead. Office doors are shut and the nameplates too dark to read. ' +
                   'The elevator lobby is north, a study nook west, the stairwell door east.',
               exits: { n: 'g4L', w: 'g4N', e: jammed() },
               see: { 'doors|office doors|offices': 'Shut. Locked. You try one anyway. Locked.',
                      'nameplates|nameplate': 'Too dark to read. You could swear one of them has your name.',
                      'stairwell door|door': 'The stairwell door. It is jammed.',
                      'lights|light': 'One fluorescent tube flickers at the far end of the hall, like it is trying to tell you something.' } },
        g4L: gLobby(4, 'The elevator lobby. Its button is the only steady light on the floor. The hallway is south.', { s: 'g4H' }),
        g4N: { name: 'Study nook', area: 'Gates 4F', light: 'dim',
               desc: 'A study nook with beanbags. A whiteboard. One wall outlet still has a little green light above it.',
               exits: { e: 'g4H' },
               see: { 'beanbags|beanbag': 'Somebody has been sleeping here. Not tonight, you hope.',
                      'whiteboard|board': 'Someone has written "ARE YOU STILL HERE?" and underlined it twice.',
                      'outlet|wall outlet|light|green light': 'A working outlet. You could charge your phone here ("charge phone").' },
               act: function (c) {
                   if (!is(c, /\b(charge|plug)\b/)) return false;
                   if (!E.has('phone')) { E.say('You have nothing to charge.'); return true; }
                   E.G().battery = 100;
                   E.say('You plug in your phone for a while. Battery 100%.');
                   return true;
               } },
        g4S: gLanding(4, true, 'w', 'g4H'),

        g5L: gLobby(5, 'The elevator lobby. A cold draft comes from the east.', { e: 'g5B' }),
        g5B: { name: 'Atrium balcony', area: 'Gates 5F', light: 'dim',
               desc: 'A balcony over the atrium. Far below, the floor is lost in black. Somewhere down there, something drips. ' +
                   'The stairwell is north, the elevators west. To the south, the balcony narrows into an alcove.',
               exits: { n: 'g5S', s: 'g5F', w: 'g5L' },
               see: { 'atrium|floor|below|dark': 'You look down. The dark looks back, patiently.',
                      'railing|rail': 'Cold metal. Someone has scratched a tally into it: |||| |||| |||. Turns? Days?' } },
        g5F: { name: 'Alcove', area: 'Gates 5F', light: 'dark',
               dark: 'A narrow alcove. There is a heavy door in the east wall, with a sign you can\'t read in the dark.',
               desc: 'A narrow alcove you have never noticed before. A heavy fire door in the east wall has a faded sign: "TO WEAN HALL".',
               exits: { n: 'g5B', e: function () {
                   E.say('You push the heavy fire door. It swings shut behind you, and the click sounds very final.');
                   E.nextStage();
               } },
               see: { 'sign|faded sign': function () { return E.lit() ? 'It says "TO WEAN HALL". The letters are faded, but someone has traced them over in pencil.' : 'Too dark to read.'; },
                      'door|fire door|heavy door': 'A heavy fire door. It opens east.' } },
        g5S: gLanding(5, false, 's', 'g5B'),

        g6L: gLobby(6, 'The elevator lobby. Through a doorway to the west, small lights blink in the dark. The stairwell door is east.',
            { w: 'g6Lab', e: jammed() }),
        g6Lab: { name: 'Machine room', area: 'Gates 6F', light: 'dim',
                 desc: 'Rows of servers blink in the dark like a city at night. One terminal is awake. A metal cabinet stands in the corner.',
                 exits: { e: 'g6L' },
                 see: { 'servers|server|racks': 'They hum in a chord. If you listen long enough it sounds like your name.',
                        'terminal|screen|computer': 'A prompt blinks:\n$ whoami\nyou, probably\n$ where\nnot where you think' },
                 boxes: { cabinet: { names: 'metal cabinet|cabinet', desc: 'A grey metal cabinet, unlocked.', open: 'The cabinet door squeals open.' } },
                 act: function (c) {
                     if (!is(c, /^(type|use|enter|run)\b/) || !is(c, /\b(terminal|computer|command|ls|whoami)\b/)) return false;
                     E.say('You type. The terminal answers: "go to sleep". Then it types it again, faster.');
                     return true;
                 } },
        g6S: gLanding(6, true, 'w', 'g6L'),

        g7L: gLobby(7, 'The elevator lobby. A corridor of offices runs east; a kitchenette is south.', { e: 'g7F', s: 'g7K' }),
        g7F: { name: 'Faculty corridor', area: 'Gates 7F', light: 'dark',
               dark: 'A corridor. You can feel doors on both sides. There is a stairwell door at the north end.',
               desc: 'A corridor of faculty offices. Every nameplate has been replaced with a question mark. A stairwell door is north.',
               exits: { w: 'g7L', n: jammed() },
               see: { 'nameplates|nameplate|question marks': '?, ?, ?, ?. One of them is upside down: ¿.',
                      'doors|offices': 'All locked. Behind one, a printer is printing something, endlessly.' } },
        g7K: { name: 'Kitchenette', area: 'Gates 7F', light: 'dim',
               desc: 'A kitchenette. The coffee machine is warm, though no one is here. A mug says WORLD\'S OKAYEST GRAD STUDENT. There is a cupboard above the sink.',
               exits: { n: 'g7L' },
               see: { 'coffee machine|machine|coffee': 'Warm. Full. Somebody was just here, or the machine wants you to think so.',
                      'mug': 'WORLD\'S OKAYEST GRAD STUDENT. It is chipped.',
                      'sink': 'A single spoon, standing upright in the drain.' },
               boxes: { cupboard: { names: 'cupboard|cabinet', desc: 'A cupboard above the sink.', open: 'You open the cupboard.' } },
               act: function (c) {
                   if (!is(c, /\b(coffee|machine)\b/) || !is(c, /^(make|drink|use|get|brew|have|pour)\b/)) return false;
                   var g = E.G();
                   g.fatigue = Math.max(0, g.fatigue - 15);
                   E.say('You make a coffee and drink it standing up. You feel slightly less tired. Slightly.');
                   return true;
               } },
        g7S: gLanding(7, true, 's', 'g7F'),

        g8L: gLobby(8, 'The elevator lobby. A reading room is west; the stairwell is north.', { w: 'g8R', n: 'g8S' }),
        g8R: { name: 'Reading room', area: 'Gates 8F', light: 'dim',
               desc: 'A reading room with tall windows. Outside, the campus is gone. There is only fog, pressing against the glass. An armchair faces the window.',
               exits: { e: 'g8L' },
               see: { 'windows|window|fog|glass|outside': 'Fog. No Cut, no Fence, no Pittsburgh. Just grey, very close.',
                      'books|shelves': 'Every book on the shelf is the same book: "Introduction to Algorithms". Some are upside down.' },
               boxes: { armchair: { names: 'armchair|chair|cushions|cushion', desc: 'A worn armchair. The cushions are lumpy.', open: 'You dig between the cushions.' } } },
        g8S: gLanding(8, false, 's', 'g8L'),

        g9L: gLobby(9, 'The top floor. A glass door to the roof terrace is east; a lounge is west; the stairwell is north.',
            { e: 'g9T', w: 'g9U', n: 'g9S' }),
        g9T: { name: 'Terrace door', area: 'Gates 9F', light: 'dim',
               desc: 'A glass door to the roof terrace, locked. Through it, the sky has no stars at all.',
               exits: { w: 'g9L' },
               see: { 'door|glass door|terrace': 'Locked. On the far side, the terrace chairs have all been turned to face you.',
                      'sky|stars': 'No stars. No moon. Like someone forgot to render them.' } },
        g9U: { name: 'Lounge', area: 'Gates 9F', light: 'dim',
               desc: 'A lounge with a long whiteboard. Someone proved P = NP on it, then erased half the proof. A sofa sags under the window.',
               exits: { e: 'g9L' },
               see: { 'whiteboard|board|proof': '"Theorem. P = NP. Proof. Trivial, by" and then the rest is erased in a single long swipe.' },
               boxes: { sofa: { names: 'sofa|couch|cushions', desc: 'A sagging sofa.', open: 'You search under the sofa cushions.' } } },
        g9S: gLanding(9, false, 's', 'g9L')
    };

    /* --- Stage 2: Wean ---------------------------------------------------- */

    var WEAN_FLOORS = { X: 'xl', Y: 'yl', 6: 'l6' };

    function weanLobby(floor) {
        return function (c) {
            if (!is(c, /\b(button|elevator|lift)\b/) || !is(c, /^(press|push|hit|call|take|use|ride|enter|get|step|go|board|summon)\b/)) return false;
            E.flag('wfloor', floor);
            E.say('You press the call button. The doors open at once, as if the elevator was waiting just for you. You step in.');
            E.go('wE');
            return true;
        };
    }

    function reader(flag, what) {
        return function (c) {
            if (!(is(c, /\b(keycard|key card|card)\b/) && is(c, /^(use|swipe|tap|scan|hold|put|insert|wave)\b/)) &&
                !is(c, /^(swipe|tap|scan)\b/)) return false;
            if (!E.has('keycard')) { E.say('You have nothing to swipe.'); return true; }
            if (E.flag(flag)) { E.say('The reader is already green.'); return true; }
            E.flag(flag, true);
            E.say('You swipe the keycard. The reader thinks about it for a long second, then blinks green. ' + what);
            return true;
        };
    }

    var STAIR_LOOP = [
        'You count the steps. Fourteen. You arrive at a landing marked ',
        'You walk down a flight, then another, and somehow arrive at a landing marked ',
        'You climb, and climb, and step out onto a landing marked '
    ];
    function eastStair(to, label) {
        return function () { E.say(E.pick(STAIR_LOOP) + label + '.'); E.go(to); };
    }

    var SHIFT_LINES = [
        'You\'re sure this hallway was on your left a moment ago.',
        'The corridor behind you is not the one you walked down.',
        'You turn a corner you don\'t remember choosing.',
        'Somewhere, a door closes, and the floor plan quietly rearranges itself.'
    ];
    function walk6() {
        var cur = E.room().id, r = Math.random(), dest;
        if (cur !== 'bb' && r < 0.22) dest = 'bb';
        else if (r < 0.3) dest = Math.random() < 0.5 ? 's6' : 'l6';
        else dest = E.pick(['j1', 'j2', 'j3', 'j4'].filter(function (x) { return x !== cur; }));
        if (Math.random() < 0.4) E.say(E.pick(SHIFT_LINES));
        E.go(dest);
    }
    var WALK = { n: walk6, s: walk6, e: walk6, w: walk6 };

    var PROBLEMS = [
        'Prove that every planar map can be coloured with four colours. Show all work.',
        'Find a polynomial-time algorithm for 3-SAT, or prove that none exists.',
        'Does every Collatz sequence reach 1? Justify your answer.',
        'Let t be the number of hours you have been awake. Prove that t is finite.'
    ];

    function blackboardThink(c) {
        if (!is(c, /^(solve|think|work|write|try|attempt|prove|answer|study|ponder|consider|do)\b/)) return false;
        E.G().fatigue += 10;
        E.say(E.pick([
            'You stare at the problem. The symbols blur. The floor under the blackboard looks very comfortable.',
            'You pick up the chalk and write a line. When you look again, the line is gone. You are so tired.',
            'You almost see it. Almost. Your eyes close for a second, and the idea slips away.'
        ]));
        return true;
    }

    var GUARD = { guard: { names: 'security guard|guard', desc: 'A security guard in a reflective vest, arms crossed.',
                           talk: function () { return E.G().evac && E.G().evac.left > 0 ? '"Not until the all-clear," the guard says, without looking at you.' : '"Go on in," the guard says.'; } } };

    function addRooms(more) { Object.keys(more).forEach(function (k) { ROOMS[k] = more[k]; }); }

    addRooms({
        xb: { name: 'Bridge landing', area: 'Wean · Floor ?', light: 'dim',
              desc: 'The fire door has sealed itself behind you. This is Wean Hall: concrete, low ceilings, the smell of old chalk. ' +
                  'A sign on the wall reads FLOOR ?, the letter long since worn away. A corridor runs west.',
              exits: { w: 'x1', e: says('The fire door has no handle on this side.') },
              see: { 'sign|floor sign': 'FLOOR ?. Under the ?, very faintly, you can make out an X.',
                     'fire door|door': 'No handle on this side. You are not going back to Gates.' } },
        x1: { name: 'Main corridor', area: 'Wean · Floor X', light: 'dim',
              desc: 'A long concrete corridor by the main entrance. The glass doors look out on nothing but fog. ' +
                  'Halls branch north and south; the corridor continues west, and the bridge landing is east.',
              exits: { e: 'xb', w: 'x2', n: 'xn', s: 'xv' },
              see: { 'doors|glass doors|entrance|main entrance|fog': 'The main entrance. Outside is pure fog. The doors are locked.' },
              act: function (c) {
                  if (!is(c, /^(go out|leave|exit|open)\b/) || !is(c, /\b(door|doors|out|outside|building|entrance)\b/) || E.G().evac) return false;
                  E.say('The entrance doors won\'t open. The fog presses against the glass, patient.');
                  return true;
              } },
        x2: { name: 'West corridor', area: 'Wean · Floor X', light: 'dim',
              desc: 'The corridor narrows. A lecture hall is north, a drafting room south, the elevator lobby west.',
              exits: { e: 'x1', w: 'xl', n: 'xh', s: 'xd' } },
        xl: { name: 'Elevator lobby, X', area: 'Wean · Floor X', light: 'dim',
              desc: 'A single elevator. Its call button is the only steady light on this floor.',
              exits: { e: 'x2' }, act: weanLobby('X'),
              see: { 'elevator|button|call button': 'A call button. You have a feeling the elevator is waiting.' } },
        xh: { name: 'Lecture hall', area: 'Wean · Floor X', light: 'dim',
              desc: 'Tiered seats descend into the dark. A projector shows a single slide: a blank white square.',
              exits: { s: 'x2' },
              see: { 'seats|rows': 'Rows of folding seats. A few are folded down, as if people just left.',
                     'projector|slide|square|screen': 'A white square. The longer you look, the more it looks like a door.' } },
        xd: { name: 'Drafting room', area: 'Wean · Floor X', light: 'dim',
              desc: 'Slanted drafting tables, rulers, T-squares. A locker with no lock stands by the door.',
              exits: { n: 'x2' },
              see: { 'tables|drafting tables|rulers': 'Someone drew a floor plan of this building. None of the stairs connect.' },
              boxes: { locker: { names: 'locker', desc: 'A grey locker with no lock.', open: 'The locker door rattles open.' } } },
        xv: { name: 'Vending alcove', area: 'Wean · Floor X', light: 'dim',
              desc: 'Two vending machines glow. One sells only coffee. The other sells only regret, at $1.50. Both have a pickup tray.',
              exits: { n: 'x1' },
              see: { 'machines|vending machines|machine': 'COFFEE · COFFEE · COFFEE. REGRET · REGRET · REGRET (sold out).' },
              boxes: { tray: { names: 'pickup tray|tray|trays', desc: 'The pickup trays at the bottom of the machines.', open: 'You reach into the trays.' } },
              act: function (c) {
                  if (!is(c, /^(buy|purchase|get)\b/) || !is(c, /\b(coffee|regret|drink)\b/)) return false;
                  E.say('You have no cash. You never have cash.');
                  return true;
              } },
        xn: { name: 'Bulletin hall', area: 'Wean · Floor X', light: 'dim',
              desc: 'A hall plastered with notices, layers deep. One notice is newer than the rest. A stairwell door is east.',
              exits: { s: 'x1', e: 'xe' },
              see: { 'notice|newer notice|new notice': 'NOTICE: Access to FLOOR 6 requires a keycard. Lost your card? Check the lost-and-found box in the back office, FLOOR Y.',
                     'notices|bulletin|board': 'Seminars, lost cats, room swaps. One flyer: "TONIGHT, FLOOR 6: Random Walks on Graphs You Can\'t See." Another: "Ballroom social, Saturday! Dress to impress." And one newer notice.' } },
        xe: { name: 'East stairwell, X', area: 'Wean · Floor X', light: 'dim',
              desc: 'A stairwell. A big X is painted on the wall. One flight goes up, one goes down.',
              exits: { w: 'xn' }, stairs: { up: eastStair('ye', 'Y'), down: eastStair('ye', 'Y') },
              see: { 'x|wall|letter': 'X. Like a variable, waiting to be solved.' } },

        ye: { name: 'East stairwell, Y', area: 'Wean · Floor Y', light: 'dim',
              desc: 'A stairwell. A brass plaque reads "Y (formerly 4, formerly 8)". One flight goes up, one goes down. A hall leads west.',
              exits: { w: 'y1' }, stairs: { up: eastStair('xe', 'X'), down: eastStair('xe', 'X') },
              see: { 'plaque|brass plaque': '"Y (formerly 4, formerly 8)." Underneath, scratched in: "formerly X?"' } },
        y1: { name: 'East hall', area: 'Wean · Floor Y', light: 'dim',
              desc: 'A hall lined with lab doors. An office is north, a machine shop south. The hall continues west; the stairwell is east.',
              exits: { e: 'ye', w: 'y2', n: 'ya', s: 'y6' },
              see: { 'lab doors|doors': 'Locked, with handwritten signs: "EXPERIMENT IN PROGRESS. DO NOT OPEN UNTIL 1987."' } },
        ya: { name: 'Advisor\'s office', area: 'Wean · Floor Y', light: 'dim',
              desc: 'An office buried in papers. A mug of tea, still warm. A desk with a drawer.',
              exits: { s: 'y1' },
              see: { 'papers|paper': 'Drafts of a paper. Your name is on it, as third author. You don\'t remember writing it.',
                     'tea|mug': 'Still warm. Whoever was here left a moment ago.' },
              boxes: { drawer: { names: 'desk drawer|drawer|desk', desc: 'A desk drawer.', open: 'You slide the drawer open.' } } },
        y6: { name: 'Machine shop', area: 'Wean · Floor Y', light: 'dim',
              desc: 'Lathes and drill presses under dust sheets, like sleeping animals. A toolbox sits on the bench.',
              exits: { n: 'y1' },
              see: { 'lathes|drill presses|sheets|machines': 'Under the sheets, something shifts. Probably the draft.' },
              boxes: { toolbox: { names: 'toolbox|tool box|box', desc: 'A red toolbox.', open: 'You flip open the toolbox.' } } },
        y2: { name: 'Junction', area: 'Wean · Floor Y', light: 'dim',
              desc: 'A four-way junction. Every direction looks the same: concrete, pipes, one buzzing light.',
              exits: { e: 'y1', n: 'y3', w: 'yl', s: 'y4' },
              see: { 'pipes': 'The pipes knock, three times, then stop.', 'light': 'It buzzes in B flat.' } },
        y3: { name: 'Bending corridor', area: 'Wean · Floor Y', light: 'dim',
              desc: 'The corridor bends, and bends again. A door to the west says OFFICE. The corridor goes on north and east; the junction is south.',
              exits: {
                  s: 'y2', w: 'y5',
                  n: function () { E.say('You follow the corridor north. It bends left, then left, then left again, and you step out into the junction. From the other side.'); E.go('y2'); },
                  e: function () { E.say('The corridor curls around on itself and drops you somewhere you have been before.'); E.go('y1'); }
              } },
        y5: { name: 'Back office', area: 'Wean · Floor Y', light: 'dim',
              desc: 'A cramped back office. A cardboard box marked LOST & FOUND sits on a filing cabinet.',
              exits: { e: 'y3' },
              see: { 'filing cabinet|cabinet': 'Every drawer is labelled "MISC".' },
              boxes: { lostfound: { names: 'lost and found box|lost and found|lost found|cardboard box|box',
                                    desc: 'A cardboard box marked LOST & FOUND.', open: 'You dig through the lost-and-found box.' } } },
        yl: { name: 'Elevator lobby, Y', area: 'Wean · Floor Y', light: 'dim',
              desc: 'A single elevator, the same one, or its twin.', exits: { e: 'y2' }, act: weanLobby('Y'),
              see: { 'elevator|button|call button': 'A call button.' } },
        y4: { name: 'Dark lab', area: 'Wean · Floor Y', light: 'dark',
              dark: 'Pitch black. Cables brush your face. You can feel a draft from the west.',
              desc: 'A lab full of dead monitors. Cables hang from the ceiling like vines. A door to the west leads to a stairwell; the junction is north.',
              exits: { n: 'y2', w: 'yw' },
              see: { 'monitors|cables|vines': 'Every monitor shows your reflection, a second late.' } },
        yw: { name: 'West stairwell, Y', area: 'Wean · Floor Y', light: 'dim',
              desc: function () {
                  return 'A narrow stairwell. The door to the flight going up is fitted with a card reader, blinking ' +
                      (E.flag('w6') ? 'green' : 'red') + '. A sign beside it says "6". The dark lab is east.';
              },
              exits: { e: 'y4' },
              stairs: {
                  up: function () { if (!E.flag('w6')) { E.say('The door won\'t open. The card reader blinks red.'); return; } E.say('The door clicks open. You climb one flight.'); E.go('s6'); },
                  down: says('The stairs down end at a wall. Someone has painted a door on it.')
              },
              see: { 'reader|card reader': function () { return E.flag('w6') ? 'Green.' : 'A card reader, blinking red. It wants a keycard.'; },
                     'sign|door': 'A door with a card reader. The sign says 6.' },
              act: reader('w6', 'The door to 6 unlocks.') },

        wE: { name: 'Elevator', area: 'Wean · elevator', light: 'dim',
              desc: function () {
                  return 'Inside the elevator. Three buttons, unlabelled: left, middle and right. Below them, a small card reader blinks ' +
                      (E.flag('e6') ? 'green' : 'red') + '. The doors are open.';
              },
              exits: { out: function () { E.go(WEAN_FLOORS[E.flag('wfloor')]); } },
              see: { 'buttons|button|panel': 'Three buttons, worn smooth. The labels have been scraped off. Left, middle, right.',
                     'reader|card reader': function () { return E.flag('e6') ? 'Green.' : 'A card reader, blinking red.'; } },
              act: function (c) {
                  if (reader('e6', 'Something in the panel clicks.')(c)) return true;
                  if (is(c, /^(out|leave|exit|get out|step out|go out|n|s|e|w|north|south|east|west)\b/)) {
                      E.go(WEAN_FLOORS[E.flag('wfloor')]); return true;
                  }
                  if (!is(c, /\b(button|left|middle|right|center|centre)\b/) || !is(c, /^(press|push|hit|use|choose|select|left|middle|right|center|centre)\b/)) return false;
                  var m = c.n.match(/\b(left|middle|right|center|centre)\b/);
                  if (!m) { E.say('Which one? There are three unlabelled buttons: left, middle and right.'); return true; }
                  var slot = { left: 0, middle: 1, center: 1, centre: 1, right: 2 }[m[1]];
                  var dest = E.flag('wmap')[slot];
                  if (dest === '6' && !E.flag('e6')) { E.say('The button lights up, then fades. Beneath the panel, the card reader blinks red.'); return true; }
                  if (dest === E.flag('wfloor')) { E.say('The doors close, think about it, and open again. Nothing has changed.'); return true; }
                  E.flag('wfloor', dest);
                  E.say('The doors close. The elevator moves, sideways it feels like, then stops. The doors open on a floor marked ' +
                      (dest === 'X' ? '?' : dest) + '. You step out.');
                  E.go(WEAN_FLOORS[dest]);
                  return true;
              } },

        s6: { name: 'Stairwell, 6', area: 'Wean · Floor 6', light: 'dim',
              desc: 'The stairwell opens onto floor 6. The number is painted big and fresh, the only real number in the building. A corridor leads east.',
              exits: { e: walk6 },
              stairs: { down: function () { E.say('You take the stairs down and end up on Y.'); E.go('yw'); },
                        up: says('There is no up from here. There has never been an up from here.') } },
        l6: { name: 'Elevator lobby, 6', area: 'Wean · Floor 6', light: 'dim',
              desc: 'The elevator lobby on 6. A corridor leads west.',
              exits: { w: walk6 }, act: weanLobby('6') },
        j1: { name: 'Corridor', area: 'Wean · Floor 6', light: 'dim', exits: WALK,
              desc: 'A corridor that seems to go on forever in every direction.' },
        j2: { name: 'Corridor junction', area: 'Wean · Floor 6', light: 'dim', exits: WALK,
              desc: 'A junction. Four ways out. You\'re fairly sure there were three a moment ago.' },
        j3: { name: 'Corridor', area: 'Wean · Floor 6', light: 'dim', exits: WALK,
              desc: 'Doors with no numbers. A water fountain runs by itself.',
              see: { 'fountain|water fountain': 'It runs and runs. You drink. It tastes like chalk.' } },
        j4: { name: 'Corridor', area: 'Wean · Floor 6', light: 'dim', exits: WALK,
              desc: 'A corridor lit by a single EXIT sign. It points at the wall.',
              see: { 'exit sign|sign': 'EXIT, and an arrow pointing into solid concrete.' } },
        bb: { name: 'The blackboard', area: 'Wean · Floor 6', light: 'dim', exits: WALK,
              desc: function () {
                  return 'A public blackboard, the old green kind, fills the wall. On it, in careful chalk, a single problem:\n"' +
                      PROBLEMS[E.flag('problem')] + '"\nThe floor beneath it is worn smooth, as if many people have stood here thinking. Or lain here.';
              },
              see: { 'blackboard|board|problem|chalk writing': function () { return 'The problem reads: "' + PROBLEMS[E.flag('problem')] + '" Your eyes ache just looking at it.'; },
                     'floor': 'Worn smooth. It looks, honestly, very comfortable.' },
              act: function (c) {
                  if (is(c, /^(lie|lay|sleep|nap|rest|go to sleep|fall asleep|close eyes|close my eyes)\b/)) {
                      E.say('You lie down on the floor beneath the blackboard. The chalk dust settles. The problem floats above you, and for a moment it almost makes sense. You feel yourself falling asleep…');
                      E.nextStage();
                      return true;
                  }
                  return blackboardThink(c);
              },
              enter: function () { if (!E.flag('chalkPlaced')) { E.flag('chalkPlaced', true); E.place('bb', 'chalk'); } } },

        wout: { name: 'Outside Wean', area: 'Outside', light: 'dim', evacZone: true,
                desc: 'You stand in the cold with a crowd of people you don\'t recognise, all in pyjamas. Strobes flash in the windows. A security guard stands by the doors. The Fence is north; some steps are east.',
                exits: { n: 'wfence', e: 'wsteps' }, people: GUARD },
        wfence: { name: 'The Fence', area: 'Outside', light: 'dim', evacZone: true,
                  desc: 'The Fence, painted so many times it is thicker than it is tall. Tonight\'s paint says: GO TO SLEEP.',
                  exits: { s: 'wout' },
                  see: { 'fence|paint': 'GO TO SLEEP, in letters a metre high. The paint is still wet.' } },
        wsteps: { name: 'Steps', area: 'Outside', light: 'dim', evacZone: true,
                  desc: 'Steps leading up to a building that isn\'t there any more. Just fog where it should be.',
                  exits: { w: 'wout' } }
    });

    /* --- Stage 3: the Tidal Town ------------------------------------------- */

    // A 16-turn cycle: 0-4 low, 5-7 rising, 8-12 high, 13-15 falling.
    function phase() { return (E.st() + (E.flag('tideOff') || 0)) % 16; }
    function tide() { var p = phase(); return p <= 4 ? 'low' : p <= 7 ? 'rising' : p <= 12 ? 'high' : 'falling'; }
    var TIDE_ICON = { low: '▁', rising: '▃', high: '█', falling: '▆' };
    function tideNext() {
        var p = phase(), at = p < 5 ? 5 : p < 8 ? 8 : p < 13 ? 13 : 16;
        return { turns: at - p, what: { 5: 'rising', 8: 'high', 13: 'falling', 16: 'low' }[at] };
    }

    // What the Merchant thinks each thing is worth. Never shown to the player.
    var VALUES = { shell: 1, glass: 2, watch: 2, compass: 3, starlight: 4, calculator: 2, chalk: 1, glove: 0, exams: 0, keycard: 1 };
    var SHINE = ['no', 'one', 'two', 'three', 'four'];
    var MERCHANT_RULES = '"I count in shine," the Merchant says. "Show me a thing and I\'ll tell you its shine. The ferry ticket is five or six shine; ' +
        'the dance shoes, four or five. Offer at least my price and it\'s yours, and I never give change. Come up one short and I\'ll tell you so. ' +
        'Insult me three times and I close until the tide has gone all the way round." (Try "show shell to merchant", then "offer shell and watch for shoes".)';
    var REACT = ['doesn\'t even glance at it', 'shrugs', 'nods slowly', 'raises an eyebrow, interested',
        'goes very still and tries hard to look uninterested'];

    function itemsIn(text) {
        // "shell and watch", "shell, watch" -> item ids in your inventory (or null + the missing word)
        var parts = text.split(/,| and | \+ /).map(function (s) { return s.trim(); }).filter(Boolean);
        var ids = [], missing = null;
        parts.forEach(function (p) {
            var id = E.findInv(p), found = id ? [id] : [];
            // "shell watch" with no "and": try word by word
            if (!id) p.split(' ').forEach(function (word) { var w = E.findInv(word); if (w && found.indexOf(w) < 0) found.push(w); });
            if (!found.length) { if (!missing) missing = p; return; }
            found.forEach(function (f) { if (ids.indexOf(f) < 0) ids.push(f); });
        });
        return { ids: ids, missing: missing };
    }

    function merchant(c) {
        if (is(c, /^(show|offer|trade|give|sell|buy|purchase|ask|haggle|bargain|barter|pay)\b/) === false) return false;
        var st = E.st();
        var stock = E.flag('stock');
        if (is(c, /^(buy|purchase|ask|haggle|bargain|barter)\b/)) {
            if (is(c, /\b(ticket|shoes|price|cost)\b/) || is(c, /^(buy|purchase)\b/)) {
                E.say(stock.length ? MERCHANT_RULES : '"I have nothing left that you need," the Merchant says.');
            } else {
                E.say('"I answer questions about prices," the Merchant says. "Ask about the ticket. Or the shoes."');
            }
            return true;
        }
        if (is(c, /^show\b/)) {
            var what = c.n.replace(/^show /, '').replace(/ to (the )?merchant$/, '').trim();
            var id = E.findInv(what);
            if (!id) { E.say('You aren\'t carrying that.'); return true; }
            var v = VALUES[id] || 0;
            var valued = E.flag('valued') || {};
            valued[id] = true;
            E.flag('valued', valued);
            E.say('You hold out ' + E.itemName(id) + '. The Merchant ' + REACT[Math.min(4, v)] + '. "' + SHINE[Math.min(4, v)].replace(/^./, function (ch) { return ch.toUpperCase(); }) + ' shine."');
            return true;
        }
        if (E.flag('refuse') > st) { E.say('The Merchant has turned their back. "Come back when the tide has gone all the way round."'); return true; }
        var m = c.n.match(/^(?:offer|trade|give|sell|pay)\s+(.+?)\s+(?:for|in exchange for|to merchant for)\s+(.+)$/);
        if (!m) { E.say('"Make a proper offer," the Merchant says. "This and that, for the ticket. Or for the shoes." (Try "offer shell and watch for ticket".)'); return true; }
        var target = /ticket/.test(m[2]) ? 'ticket' : /shoe/.test(m[2]) ? 'shoes' : null;
        if (!target) { E.say('"I only sell two things tonight: a ferry ticket and dance shoes."'); return true; }
        if (stock.indexOf(target) < 0) { E.say('"Already sold, and I don\'t sell twice."'); return true; }
        var offer = itemsIn(m[1].replace(/ to (the )?merchant$/, ''));
        if (offer.missing) { E.say('You don\'t have "' + offer.missing + '".'); return true; }
        if (!offer.ids.length) { E.say('Offer what?'); return true; }
        var sum = offer.ids.reduce(function (a, id) { return a + (VALUES[id] || 0); }, 0);
        var price = E.flag('price')[target];
        if (sum >= price) {
            offer.ids.forEach(function (id) { E.lose(id); });
            stock.splice(stock.indexOf(target), 1);
            E.give(target, true);
            E.say('The Merchant sweeps your things into a drawer before you can blink. "Done." They hand you ' + E.itemName(target) + '.');
        } else if (sum === price - 1) {
            E.say('The Merchant rubs their chin. "Almost. Add a little something, and it\'s yours."');
        } else {
            var p = E.flag('patience') - 1;
            if (p <= 0) {
                E.flag('patience', 3);
                E.flag('refuse', st + 16);
                E.say('"You insult me." The Merchant turns their back on you. "Come back when the tide has gone all the way round."');
            } else {
                E.flag('patience', p);
                E.say('The Merchant laughs, not kindly. "For ' + (target === 'ticket' ? 'a ticket' : 'shoes') + '? No." Their patience is wearing thin.');
            }
        }
        return true;
    }

    function causeway(dest) {
        return function () {
            var t = tide();
            if (t === 'high') { E.say('The causeway is under the sea. Only the tops of the marker posts show.'); return; }
            if (t === 'rising') E.say('The water is already rising around the causeway. You go anyway.');
            E.go(dest);
        };
    }

    var SAILOR_TIPS = [
        '"The tide goes round every sixteen bells," the old sailor says. "Low, rising, high, falling. Like breathing."',
        '"The ferry only comes at high water. Always has."',
        '"The Merchant loves shiny things. Don\'t overpay. They never give change."',
        '"The lighthouse keeper left years ago. Left everything behind, too. You can walk out to it at low tide. Don\'t get caught on the causeway."',
        '"There\'s treasure in the tidepool caves. But the caves fill up when the tide comes in."'
    ];

    addRooms({
        t_pier: { name: 'The pier', area: 'Tidal Town', light: 'lit',
                  desc: function () {
                      var t = tide();
                      return 'A long wooden pier. Two moons hang over the sea, one slightly behind the other. A tall lamp stands at the end of the pier. ' +
                          (t === 'high' ? 'A small ferry with a lamp on its prow bumps against the pier. The ferryman waits, hood up.'
                              : 'The water is far out; the pier\'s legs stand in wet sand.') +
                          ' The town is north. Steps lead down to the beach.';
                  },
                  exits: { n: 't_harbor', s: 't_beach' }, stairs: { down: 't_beach' },
                  see: { 'moons|moon|sky': 'Two moons. The smaller one is a little behind the bigger one, like it is following.',
                         'lamp|pier lamp': 'A tall iron lamp. It lights itself.',
                         'ferry|boat|ferryman': function () { return tide() === 'high' ? 'A small ferry. The ferryman holds out a gloved hand, waiting for a ticket.' : 'There\'s no ferry now. It only comes at high water.'; },
                         'sea|water': function () { return 'The tide is ' + tide() + '.'; } },
                  act: function (c) {
                      if (!is(c, /\b(ferry|boat)\b/) || !is(c, /^(board|take|ride|get|enter|catch|go|climb|step)\b/)) return false;
                      if (tide() !== 'high') { E.say('There is no ferry. It only comes at high water.'); return true; }
                      if (!E.has('ticket')) { E.say('The ferryman holds out a gloved hand for a ticket. You have none. The hand stays out, patient.'); return true; }
                      E.lose('ticket');
                      E.say('You hand the ferryman your ticket. They tear it in half and help you aboard. The ferry pulls away from the pier, and the town shrinks behind you into the moonlight.');
                      E.nextStage();
                      return true;
                  } },
        t_harbor: { name: 'Harbor front', area: 'Tidal Town', light: 'lit',
                    desc: 'A cobbled harbor front. A shuttered ticket booth. An old sailor sits on a bench, mending a net. The market square is north, the pier south, a boathouse east and a clockmaker\'s shop west.',
                    exits: { s: 't_pier', n: 't_square', e: 't_boathouse', w: 't_clock' },
                    see: { 'booth|ticket booth|sign': 'Shuttered. A sign: "FERRY TO THE HOTEL · SAILS AT HIGH WATER · TICKETS: ASK AT THE MARKET".',
                           'net': 'The net has no holes in it. The sailor mends it anyway.' },
                    people: { sailor: { names: 'old sailor|sailor|man|woman', desc: 'An old sailor with a face like driftwood.',
                                        talk: function () { var n = E.flag('tip') || 0; E.flag('tip', n + 1); return SAILOR_TIPS[n % SAILOR_TIPS.length]; } } } },
        t_square: { name: 'Market square', area: 'Tidal Town', light: 'lit',
                    desc: 'A small square under strings of paper lanterns. The Merchant\'s stall is heaped with odd things. A hill path climbs north; the fishmonger is east; Lamp Street is west; the harbor is south.',
                    exits: { s: 't_harbor', n: 't_hillpath', e: 't_fish', w: 't_lamp' },
                    see: { 'stall|merchant stall|things|heap': function () {
                               var s = E.flag('stock');
                               return 'Clocks, teeth, maps of places that don\'t exist. ' + (s.indexOf('shoes') >= 0 ? 'A pair of dance shoes hangs from a hook. ' : '') +
                                   (s.indexOf('ticket') >= 0 ? 'A ferry ticket is pinned under a paperweight.' : '');
                           },
                           'lanterns': 'Paper lanterns, each with a different number painted on it. All primes.' },
                    people: { merchant: { names: 'merchant|trader|shopkeeper', desc: 'The Merchant: small, sharp-eyed, wrapped in many coats.',
                                          talk: function () { return MERCHANT_RULES; } } },
                    act: merchant },
        t_fish: { name: 'Fishmonger\'s stand', area: 'Tidal Town', light: 'lit',
                  desc: function () {
                      return tide() === 'low' ? 'A stand of glistening fish, some of them faintly glowing. The fishmonger is here, arms crossed, beaming. The square is west.'
                          : 'An empty stand. A sign says "BACK AT LOW WATER". The square is west.';
                  },
                  exits: { w: 't_square' },
                  people: { fishmonger: { names: 'fishmonger|fish seller', desc: 'A big, cheerful fishmonger.',
                                          talk: function () { return tide() === 'low' ? '"Freshest catch in any dream!"' : 'There\'s nobody here.'; } } } },
        t_lamp: { name: 'Lamp Street', area: 'Tidal Town', light: 'lit',
                  desc: 'A narrow street of lamps that light themselves as you pass. The inn is north, an alley west, a chapel south, the square east.',
                  exits: { e: 't_square', n: 't_inn', w: 't_alley', s: 't_chapel' },
                  see: { 'lamps|lamp': 'They brighten as you pass and dim behind you.' } },
        t_inn: { name: 'The inn', area: 'Tidal Town', light: 'lit',
                 desc: 'A cosy inn with a fire burning and nobody tending it. A tall mirror hangs by the stairs. A wardrobe stands in the corner.',
                 exits: { s: 't_lamp' },
                 see: { 'mirror|tall mirror': function () { return E.mirror(); }, 'fire': 'It burns without wood.' },
                 boxes: { wardrobe: { names: 'wardrobe|closet', desc: 'A big wooden wardrobe.', open: 'The wardrobe creaks open.' } },
                 act: function (c) {
                     if (!is(c, /^(lie|lay|sleep|nap|rest)\b/)) return false;
                     E.say('You lie on one of the beds. You can\'t fall asleep inside a dream. You get up again.');
                     return true;
                 } },
        t_alley: { name: 'Lantern Alley', area: 'Tidal Town', light: 'dim',
                   desc: 'A narrow alley where the lanterns have gone out. Cats watch you from the gutters. Lamp Street is east.',
                   exits: { e: 't_lamp' }, see: { 'cats|cat': 'Seven cats. They blink in unison.' } },
        t_chapel: { name: 'Chapel of Bells', area: 'Tidal Town', light: 'lit',
                    desc: 'A tiny chapel holding one enormous bronze bell: the tide bell. A tide table is carved into the wall. Lamp Street is north.',
                    exits: { n: 't_lamp' },
                    see: { 'tide table|table|wall|carving': 'Carved in stone: "LOW WATER · RISING · HIGH WATER · FALLING. SIXTEEN STROKES OF THE BELL FROM LOW TO LOW. THE FERRY SAILS AT HIGH WATER. THE CAUSEWAY DROWNS AT HIGH WATER."',
                           'bell|tide bell': 'A bronze bell as big as a room. It rings when the sea is angry.' },
                    act: function (c) {
                        if (!is(c, /^(ring|hit|strike|pull)\b/)) return false;
                        E.say('You push the bell. It doesn\'t move, but very far away, something answers.');
                        return true;
                    } },
        t_hillpath: { name: 'Hill path', area: 'Tidal Town', light: 'lit',
                      desc: 'A path winding up the hill behind the town. The hilltop is north; the square is south.',
                      exits: { s: 't_square', n: 't_hilltop' }, stairs: { up: 't_hilltop', down: 't_square' } },
        t_hilltop: { name: 'Hilltop', area: 'Tidal Town', light: 'lit', evacZone: true,
                     desc: 'The top of the hill. A brass telescope points out to sea. The whole town is spread below you. The path goes back down south.',
                     exits: { s: function () { if (E.G().evac) E.evacReturn(); else E.go('t_hillpath'); } },
                     stairs: { down: function () { if (E.G().evac) E.evacReturn(); else E.go('t_hillpath'); } },
                     see: { 'telescope': 'You look through it. Across the sea stands a hotel, impossibly tall, every window lit. A ferry is crossing towards it.',
                            'town|sea': function () { return 'Below, the tide is ' + tide() + '.'; } } },
        t_clock: { name: 'Clockmaker\'s shop', area: 'Tidal Town', light: 'lit',
                   desc: 'A shop full of clocks, all ticking backwards. A bin by the door says "FREE: BROKEN THINGS". The harbor is east.',
                   exits: { e: 't_harbor' },
                   see: { 'clocks|clock': 'Every clock runs backwards. One of them is counting down. You decide not to ask to what.' },
                   boxes: { bin: { names: 'bin|free bin', desc: 'A bin: "FREE: BROKEN THINGS".', open: 'You rummage in the bin.' } } },
        t_boathouse: { name: 'Boathouse', area: 'Tidal Town', light: 'dim',
                       desc: 'A boathouse that smells of tar. A rowboat with a hole in it. A sea chest by the wall, and a brass compass hanging on a hook. The harbor is west.',
                       exits: { w: 't_harbor' },
                       see: { 'rowboat|boat|hole': 'A rowboat with a hole exactly the shape of a rowboat.', 'hook': 'A hook.' },
                       boxes: { chest: { names: 'sea chest|chest', desc: 'A battered sea chest.', open: 'You heave the chest open.' } } },
        t_beach: { name: 'The beach', area: 'Tidal Town', light: 'lit',
                   desc: function () {
                       var t = tide();
                       if (t === 'high') return 'A narrow strip of sand under the pier. The waves are right up to the rocks. The causeway east is under water, and so are the cave mouths to the west. Steps lead up to the pier.';
                       return 'Wide wet sand under the pier' + (t === 'low' ? ', shining in the moonlight. Low tide has left shells and sea glass behind.' : '.') +
                           ' A stone causeway runs east across the sand to a lighthouse island. Cave mouths open in the cliffs to the west. Steps lead up to the pier.';
                   },
                   exits: { n: 't_pier', e: causeway('t_causeway'),
                            w: function () { if (tide() === 'low' || tide() === 'falling') E.go('t_caves'); else E.say('The cave mouths are full of water.'); } },
                   stairs: { up: 't_pier' },
                   act: function (c) {
                       if (!is(c, /^(take|get|grab|pick|collect)\b/) || tide() !== 'high') return false;
                       E.say('The waves wash over the sand. Whatever was here is underwater until the tide goes out.');
                       return true;
                   } },
        t_caves: { name: 'Tidepool caves', area: 'Tidal Town', light: 'dim',
                   desc: 'Caves full of tidepools, glowing faintly blue. Water drips from the ceiling. The beach is east.',
                   exits: { e: 't_beach' },
                   see: { 'tidepools|pools|tidepool': 'Tiny stars swim in the pools. You blink, and they are just anemones.' } },
        t_causeway: { name: 'The causeway', area: 'Tidal Town', light: 'lit',
                      desc: 'A narrow stone causeway across the sand. Marker posts show how high the water comes: well over your head. The lighthouse is east, the beach west.',
                      exits: { w: 't_beach', e: 't_lhbase' },
                      see: { 'posts|marker posts': 'The water line on the posts is well above your head.' } },
        t_lhbase: { name: 'Lighthouse island', area: 'Tidal Town', light: 'lit',
                    desc: 'A rocky island with a white lighthouse. The door is open. Stairs spiral up inside. The causeway leads back west.',
                    exits: { w: causeway('t_causeway'), n: 't_lhtop' }, stairs: { up: 't_lhtop' } },
        t_lhtop: { name: 'Lamp room', area: 'Tidal Town', light: 'lit',
                   desc: 'The lamp room at the top of the lighthouse. The great lens turns slowly, though nothing drives it. The keeper\'s logbook lies open on a desk.',
                   exits: { s: 't_lhbase' }, stairs: { down: 't_lhbase' },
                   see: { 'lens|lamp': 'The lens turns. Every time it passes, you see the hotel across the sea, lit up.' },
                   boxes: { logbook: { names: 'logbook|log book|book|desk', desc: 'The keeper\'s logbook. The last entry: "Gone to the hotel. Left a spare ticket in here for whoever needs it."',
                                       open: 'You leaf through the logbook.' } } }
    });

    /* --- Stage 4: Hilbert's Hotel ------------------------------------------ */

    var OPS = [
        { t: 'n to room n+1', f: function (n) { return n + 1; } },
        { t: 'n to room n+2', f: function (n) { return n + 2; } },
        { t: 'n to room 2n', f: function (n) { return 2 * n; } },
        { t: 'n to room 2n+1', f: function (n) { return 2 * n + 1; } }
    ];
    var LIFT_FLOORS = ['h_lifthall', 'h_f1', 'h_f2', 'h_f3', 'h_f4', 'h_roof', 'h_mezz'];
    var LIFT_NAMES = ['Lobby', '1', '2', '3', '4', 'Roof', 'Mezzanine'];
    var LIFT_DISTS = [
        [0.38, 0.27, 0.15, 0.08, 0.05, 0.05, 0.02],   // mostly low
        [0.05, 0.08, 0.12, 0.20, 0.20, 0.30, 0.05],   // mostly high
        [0.08, 0.07, 0.07, 0.08, 0.07, 0.08, 0.55]    // mostly the mezzanine
    ];
    function floorOf(n) { return n < 10 ? 1 : n < 20 ? 2 : n < 30 ? 3 : 4; }
    function coaches() { return E.flag('coachAt') || []; }

    function CONCIERGE() {
        return '"Welcome, guest," the concierge says. "Your invitation says room ' + E.flag('room0') + ', though when the coaches arrive, everyone moves: listen to the announcements. ' +
            'Your room is upstairs, and the ballroom key is waiting in it. The ballroom is on the Mezzanine, and only the lift goes there. The lift has moods; its lever sets them. ' +
            'If you lose track of your room, ask me."';
    }

    function callLift(idx) {
        return function (c) {
            if (!is(c, /\b(button|lift|elevator)\b/) || !is(c, /^(press|push|hit|call|take|use|ride|enter|get|step|go|board|summon)\b/)) return false;
            E.flag('lfloor', idx);
            E.say('The lift arrives with a soft chime. You step in.');
            E.go('h_lift');
            return true;
        };
    }

    function corridor(f) {
        return {
            name: 'Guest corridor, floor ' + f, area: 'Hilbert\'s Hotel', light: 'lit',
            desc: 'A carpeted corridor, endless in both directions. Doors numbered ' + (f === 1 ? '1 to 9' : (10 * (f - 1)) + ' to ' + (10 * f - 1)) +
                ' line the walls, and then the numbers just keep going into the distance. The grand staircase and the lift are here. ' +
                '(To visit a room: "go to room 7".)',
            exits: {}, note: 'the lift ("call lift")',
            stairs: { up: f < 4 ? 'h_f' + (f + 1) : 'h_roof', down: f > 1 ? 'h_f' + (f - 1) : 'h_lobby' },
            see: { 'doors|door|numbers': 'Brass numbers. Behind most doors, someone is snoring. Behind some, someone is packing to move.',
                   'staircase|stairs': 'A grand staircase, deep red carpet.' },
            act: function (c) {
                if (callLift(f)(c)) return true;
                var m = c.n.match(/\broom (\d+)\b/) || (is(c, /^(go to|enter|open|knock|try|visit|unlock)\b/) && c.n.match(/\b(\d+)\b/));
                if (!m) return false;
                var n = +m[1];
                if (n < 1) { E.say('There is no room ' + n + '. Even here.'); return true; }
                if (n > 39) { E.say('Past 39 the numbers go on forever, but those rooms are "under renovation". Nobody you know is staying there.'); return true; }
                if (floorOf(n) !== f) { E.say('Room ' + n + ' is on floor ' + floorOf(n) + '.'); return true; }
                if (n === E.flag('myroom')) {
                    E.say('You open the door to room ' + n + '. It\'s yours: you can feel it.');
                    E.flag('myfloor', f);
                    E.go('h_myroom');
                    return true;
                }
                var wrong = (E.flag('wrong') || 0) + 1;
                E.flag('wrong', wrong);
                if (wrong >= 3) {
                    E.fail('You open room ' + n + '. It is somebody else\'s, again. Two large men from Security escort you out of the hotel, politely, and very firmly.');
                    return true;
                }
                E.say('You open room ' + n + '. Someone in a nightcap sits up in bed. "This is room ' + n + '. Not yours." (Security has been told. ' +
                    (wrong === 1 ? 'One more wrong room is a warning; ' : '') + (3 - wrong) + ' more and you\'re out.)');
                return true;
            }
        };
    }

    function twins(c) {
        if (!is(c, /^ask\b/) && !is(c, /\b(twin|bellhop)\b.*\?/)) return false;
        var side = c.n.match(/\b(left|right)\b/);
        if (!side) { E.say('Ask which twin: the left one or the right one?'); return true; }
        if (E.flag('asked')) { E.say('Both twins fold their hands. "One question per guest."'); return true; }
        var who = side[1], door = E.flag('door'), wrong = door === 'left' ? 'right' : 'left';
        var liar = E.flag('liar') === who, answer;
        if (/\bother\b/.test(c.n)) {
            answer = wrong;   // the truthful twin reports the lie; the liar lies about the truth
            E.say('The ' + who + ' twin thinks for a moment. "My brother would tell you the ' + answer.toUpperCase() + ' door."');
        } else if (/\b(door|way|ballroom|which|where|correct|right one)\b/.test(c.n)) {
            answer = liar ? wrong : door;
            E.say('The ' + who + ' twin smiles. "The ' + answer.toUpperCase() + ' door."');
        } else {
            E.say('The ' + who + ' twin tilts their head. "We only answer questions about the doors, guest." (That didn\'t count.)');
            return true;
        }
        E.flag('asked', true);
        return true;
    }

    function mezzDoor(c) {
        var side = c.n.match(/\b(left|right)\b/);
        if (!side || !is(c, /^(open|go|enter|use|take|try|choose|pick|unlock|walk|step|left|right)\b/) || is(c, /^ask\b/)) return false;
        if (!E.has('bkey')) { E.say('Both doors are locked. Each has the same brass keyhole.'); return true; }
        if (side[1] === E.flag('door')) {
            E.say('You turn the ballroom key in the ' + side[1] + ' door. It opens on warm light and music.');
            E.nextStage();
        } else {
            E.fail('You unlock the ' + side[1] + ' door and step through into a corridor that goes on forever. You walk for what feels like years. The doors you pass are numbered higher and higher, and none of them are yours.');
        }
        return true;
    }

    addRooms({
        h_dock: { name: 'Hotel dock', area: 'Hilbert\'s Hotel', light: 'lit',
                  desc: 'The ferry has gone. A wooden dock on an endless, silent shore. Ahead, steps climb to a grand hotel.',
                  exits: { n: 'h_steps' } },
        h_steps: { name: 'Hotel steps', area: 'Hilbert\'s Hotel', light: 'lit',
                   desc: 'Wide marble steps up to the hotel. A sign over the doors, in gold: "HILBERT\'S HOTEL · ALWAYS FULL · ALWAYS ROOM". Coaches come and go on the drive. The lobby is north; the dock south.',
                   exits: { n: 'h_lobby', s: 'h_dock' },
                   see: { 'sign': 'ALWAYS FULL · ALWAYS ROOM.', 'coaches|coach': 'Each coach is packed with sleepy guests, and there are always more.' } },
        h_lobby: { name: 'Grand lobby', area: 'Hilbert\'s Hotel', light: 'lit',
                   desc: 'A vast lobby under a chandelier the size of a house. A concierge stands behind the desk. A brass plaque hangs by the lift hall. The lift hall is north, a garden east, the lounge bar west, the front steps south. A grand staircase goes up.',
                   exits: { n: 'h_lifthall', e: 'h_garden', w: 'h_bar', s: 'h_steps' }, stairs: { up: 'h_f1' },
                   see: { 'plaque|brass plaque': '"The lift has moods. Its lever chooses the mood. Remember where each mood takes you." Below it, smaller: "The ballroom is on the Mezzanine. Lift only."',
                          'chandelier': 'Thousands of crystals. Each one reflects a different room.' },
                   people: { concierge: { names: 'concierge|desk clerk|clerk', desc: 'A concierge with perfect posture and no visible pupils.',
                                          talk: function () { return CONCIERGE(); } } },
                   act: function (c) {
                       if (!is(c, /^ask\b/) || !is(c, /\b(concierge|clerk|room|number)\b/)) return false;
                       E.say('The concierge runs a finger down the ledger. "Tonight you are in room ' + E.flag('myroom') + ', guest. For now."');
                       return true;
                   },
                   enter: function () {
                       if (E.flag('gotNotebook')) return;
                       E.flag('gotNotebook', true);
                       E.give('notebook', true);
                       E.say(CONCIERGE() + ' The concierge slides a little notebook across the desk. "For keeping track. Guests do lose track." (You take the notebook.)');
                   } },
        h_lifthall: { name: 'Lift hall', area: 'Hilbert\'s Hotel', light: 'lit',
                      desc: 'A hall of brass and mirrors. One lift, with a call button. The lobby is south.',
                      exits: { s: 'h_lobby' }, act: callLift(0) },
        h_lift: { name: 'The lift', area: 'Hilbert\'s Hotel', light: 'lit',
                  desc: function () {
                      return 'A brass lift, mirrored on every side. A single button says GO. A brass lever has three notches, I, II and III; it is set to ' +
                          ['I', 'II', 'III'][E.flag('lever')] + '. The indicator says: ' + LIFT_NAMES[E.flag('lfloor')] + '. The doors are open.';
                  },
                  exits: { out: function () { E.go(LIFT_FLOORS[E.flag('lfloor')]); } },
                  see: { 'lever': 'A brass lever with three notches: I, II, III. "Pull lever" moves it to the next notch, or "set lever to II".',
                         'button|go button': 'A single button: GO.' },
                  act: function (c) {
                      if (is(c, /^(out|leave|exit|get out|step out|go out|n|s|e|w|north|south|east|west)\b/)) { E.go(LIFT_FLOORS[E.flag('lfloor')]); return true; }
                      if (is(c, /\blever\b/)) {
                          var m = c.n.match(/\b(iii|ii|i|1|2|3|one|two|three)\b(?!.*\blever\b)/);
                          var v = m ? { i: 0, 1: 0, one: 0, ii: 1, 2: 1, two: 1, iii: 2, 3: 2, three: 2 }[m[1]] : (E.flag('lever') + 1) % 3;
                          E.flag('lever', v);
                          E.say('Clunk. The lever is at ' + ['I', 'II', 'III'][v] + '.');
                          return true;
                      }
                      if (!is(c, /^(press|push|hit|go|ride|use)\b/) && !is(c, /^(up|down)$/)) return false;
                      var dist = LIFT_DISTS[E.flag('levermap')[E.flag('lever')]], r = Math.random(), i = 0;
                      while (i < dist.length - 1 && r >= dist[i]) { r -= dist[i]; i++; }
                      var from = E.flag('lfloor');
                      E.flag('lfloor', i);
                      E.say(i === from ? 'The lift hums, thinks, and opens on the same floor.' :
                          'The lift hums and moves, up or down or sideways. The indicator settles on ' + LIFT_NAMES[i] + '. The doors open, and you step out.');
                      E.go(LIFT_FLOORS[i]);
                      return true;
                  } },
        h_f1: corridor(1), h_f2: corridor(2), h_f3: corridor(3), h_f4: corridor(4),
        h_myroom: { name: 'Your room', area: 'Hilbert\'s Hotel', light: 'lit',
                    desc: 'A small room that feels like yours: your posters, your messy desk, your pillow. A garment bag hangs on the door. The corridor is outside.',
                    exits: { out: function () { E.go('h_f' + E.flag('myfloor')); } },
                    see: { 'posters|desk': 'Your things. Exactly as you left them, in a place you\'ve never been.' },
                    boxes: { bag: { names: 'garment bag|bag', desc: 'A black garment bag with a tag: "FOR TONIGHT".', open: 'You unzip the garment bag.' } },
                    act: function (c) {
                        if (is(c, /^(lie|lay|sleep|nap|rest)\b/)) { E.say('You lie down. Nothing happens; you\'re already dreaming.'); return true; }
                        if (is(c, /^(out|leave|exit|go out|n|s|e|w|north|south|east|west)\b/)) { E.go('h_f' + E.flag('myfloor')); return true; }
                        return false;
                    } },
        h_roof: { name: 'Roof garden', area: 'Hilbert\'s Hotel', light: 'lit',
                  desc: 'A roof garden among the stars. Far across the sea, the lights of the tidal town. The staircase goes down; the lift is here.',
                  exits: {}, note: 'the lift ("call lift")', stairs: { down: 'h_f4' }, act: callLift(5),
                  see: { 'stars': 'Close enough to touch. You don\'t. It seems rude.', 'town|sea': 'The two moons are setting over the town.' } },
        h_mezz: { name: 'Mezzanine', area: 'Hilbert\'s Hotel', light: 'lit',
                  desc: 'A gilded antechamber. Two identical doors, LEFT and RIGHT. Music leaks from behind one of them. Two identical bellhops, twins, stand one by each door. Between them, a brass sign: "ONE OF US ALWAYS TELLS THE TRUTH. ONE OF US ALWAYS LIES." The lift is behind you.',
                  exits: {}, note: 'the lift ("call lift")', people: {
                      left: { names: 'left twin|left bellhop', desc: 'A bellhop in red. Exactly like the other one.', talk: '"Ask me one question, guest. Only one, between the two of us. One of us always tells the truth, and one of us always lies."' },
                      right: { names: 'right twin|right bellhop', desc: 'A bellhop in red. Exactly like the other one.', talk: '"Ask me one question, guest. Only one, between the two of us. One of us always tells the truth, and one of us always lies."' },
                      both: { names: 'twins|bellhops|bellhop|twin', desc: 'Identical twins. One always tells the truth; one always lies. They will answer one question, together.',
                              talk: '"One question, guest. Ask the left one or the right one." (Try: ask left twin which door leads to the ballroom.)' }
                  },
                  see: { 'doors|door|left door|right door': 'Two identical doors, each with a brass keyhole. Music behind one of them. You can\'t tell which.' },
                  act: function (c) { return callLift(6)(c) || twins(c) || mezzDoor(c); } },
        h_bar: { name: 'Lounge bar', area: 'Hilbert\'s Hotel', light: 'dim',
                 desc: 'A low-lit lounge. A pianist plays a slow standard on a grand piano. The lobby is east.',
                 exits: { e: 'h_lobby' },
                 see: { 'piano|grand piano': 'A black grand. The pianist plays without looking at the keys, or at anything.' },
                 people: { pianist: { names: 'pianist|piano player', desc: 'The pianist, eyes closed.', talk: '"Do you play?" the pianist asks, without stopping.' } } },
        h_garden: { name: 'Garden', area: 'Hilbert\'s Hotel', light: 'lit', evacZone: true,
                    desc: 'A formal garden of clipped hedges and moonlit fountains. A tennis courtyard is north; a hedge garden east; the lobby west.',
                    exits: { w: function () { if (E.G().evac) E.evacReturn(); else E.go('h_lobby'); }, n: 'h_court', e: 'h_hedge' },
                    see: { 'fountains|fountain': 'The water falls upward.' } },
        h_court: { name: 'Tennis courtyard', area: 'Hilbert\'s Hotel', light: 'lit', evacZone: true,
                   desc: 'A grass tennis court under floodlights. The net sags a little. The garden is south.',
                   exits: { s: 'h_garden' } },
        h_hedge: { name: 'Hedge garden', area: 'Hilbert\'s Hotel', light: 'lit', evacZone: true,
                   desc: 'Hedges clipped into the shapes of numbers: 0, 1, 1, 2, 3, 5, 8. The garden is west.',
                   exits: { w: 'h_garden' }, see: { 'hedges|numbers': '0, 1, 1, 2, 3, 5, 8, and an unfinished hedge.' } }
    });

    /* --- Stage 5: the social --------------------------------------------- */

    var DANCERS = [['Priya', 'she'], ['Alex', 'he'], ['Sam', 'they'], ['Jordan', 'he'], ['Mei', 'she'], ['Diego', 'he'],
        ['Hannah', 'she'], ['Kenji', 'he'], ['Rosa', 'she'], ['Wren', 'they'], ['Tomás', 'he'], ['Ola', 'she']];
    var POSS = { he: 'his', she: 'her', they: 'their' };
    var PASSING = [
        '{n} waltzes past with a partner, both of them laughing.',
        '{n} sits at the side of the room, changing {p} shoes.',
        '{n} walks past with a glass of water.',
        '{n} stands near the band, tapping {p} foot.',
        '{n} spins out of a turn and nearly bumps into you. "Sorry!"',
        '{n} is chatting with friends by the windows.'
    ];
    function fill(s, d) { return s.replace('{n}', d[0]).replace(/\{p\}/g, POSS[d[1]]); }

    function social() {
        if (E.room().id !== 's_ball') return;
        var st = E.st(), g = E.flag('glance');
        if (g && g.until < st) { E.say(DANCERS[g.i][0] + ' looks away and walks off.'); E.flag('glance', null); g = null; }
        if (!g && Math.random() < 0.4) {
            var i = E.rnd(DANCERS.length);
            E.flag('glance', { i: i, until: st + 2 });
            E.say(DANCERS[i][0] + ' glances your way and smiles.', 'quest');
        } else if (Math.random() < 0.6) {
            E.say(fill(E.pick(PASSING), DANCERS[E.rnd(DANCERS.length)]));
        }
    }

    function ask(c) {
        if (!is(c, /^(ask|invite|dance with|request)\b/) && !is(c, /^(may i|shall we|would you like|want to) .*dance/)) return false;
        if (!is(c, /\bdance\b/) && !is(c, /^(invite|ask) /)) return false;
        var g = E.flag('glance');
        var named = null;
        DANCERS.forEach(function (d, i) { if (c.n.indexOf(d[0].toLowerCase().replace('á', 'a')) >= 0) named = i; });
        var pron = c.n.match(/\b(him|her|them)\b/);
        if (named !== null && (!g || g.i !== named)) { E.say(DANCERS[named][0] + ' doesn\'t notice you. Wait until someone glances your way.'); return true; }
        if (!g) { E.say('You ask the air. The air declines. (Wait until someone glances your way, then ask.)'); return true; }
        var d = DANCERS[g.i];
        if (named === null && pron && { him: 'he', her: 'she', them: 'they' }[pron[1]] !== d[1] && pron[1] !== 'them') {
            E.say('Who? ' + d[0] + ' is the one looking at you. (' + d[0] + ' goes by ' + d[1] + '.)');
            return true;
        }
        E.flag('glance', null);
        E.askToDance(d[0], d[1]);
        return true;
    }

    addRooms({
        s_foyer: { name: 'Ballroom foyer', area: 'The Social', light: 'lit',
                   desc: 'A foyer of red velvet. Through the doors to the north, a waltz is playing. A coat check is west; a powder room east.',
                   exits: { n: 's_ball', w: 's_coat', e: 's_powder' } },
        s_coat: { name: 'Coat check', area: 'The Social', light: 'lit',
                  desc: 'A coat check counter. The attendant takes a coat from someone and hands them, in exchange, a number: ∞. The foyer is east.',
                  exits: { e: 's_foyer' },
                  people: { attendant: { names: 'attendant|coat check', desc: 'The coat check attendant.', talk: '"Check anything you don\'t want to dance in," the attendant says.' } },
                  act: function (c) {
                      if (!is(c, /^(check|give|hand|leave)\b/) || !is(c, /\b(shirt|dirty shirt|coat|tshirt|t shirt)\b/)) return false;
                      if (E.wearing('dirty_shirt')) { E.say('"You\'re wearing it," the attendant says. "Change first. The powder room is across the hall."'); return true; }
                      if (!E.has('dirty_shirt')) { E.say('You have nothing to check.'); return true; }
                      E.lose('dirty_shirt');
                      E.say('The attendant takes your dirty shirt with two fingers and hands you a ticket numbered ∞.');
                      return true;
                  } },
        s_powder: { name: 'Powder room', area: 'The Social', light: 'lit',
                    desc: 'A powder room with a long gilt mirror and soft lights. The perfect place to change. The foyer is west.',
                    exits: { w: 's_foyer' },
                    see: { 'mirror|gilt mirror': function () { return E.mirror(); } } },
        s_ball: { name: 'The ballroom', area: 'The Social', light: 'lit',
                  desc: 'Chandeliers, a live band, and couples turning counterclockwise around the floor. People stand along the edge chatting between dances, glancing around for partners. The foyer is south.',
                  exits: { s: 's_foyer' }, act: ask,
                  see: { 'band': 'A trio: piano, bass, violin. The violinist looks like the pianist from the hotel bar.',
                         'couples|floor|dancers': 'Everyone travels the line of dance, counterclockwise, and nobody crashes. Mostly.' } }
    });

    /* --- Stages -------------------------------------------------------------- */

    function evacQuest(rooms, prompt, ok, win, lose, outside, back, clear, guard) {
        return { rooms: rooms, prompt: prompt, ok: ok, win: win, lose: lose,
                 after: function () { E.evac({ outside: outside, back: back, turns: 6 + E.rnd(4), clear: clear, guard: guard }); } };
    }

    var STAGES = [null, {
        name: 'Gates Hillman Center', short: 'Gates', start: 'g4H', fatigue: true,
        intro: 'It\'s late. You walk from your dorm to the 4th floor of the Gates Hillman Center, the way you always do.\n\n' +
            'But tonight nothing looks familiar. Most of the lights are dim, and some are dead. The building is silent. ' +
            'You can barely see anything, except the elevator. That, at least, you know.',
        hints: [
            '…you\'re not supposed to stay in this building.',
            '…something is waiting for you somewhere older, somewhere more concrete.',
            '…you should go to Wean Hall.',
            '…the way to Wean is through an alcove on the 5th floor, past the atrium balcony.'
        ],
        quests: {}, questCount: [0, 0]
    }, {
        name: 'Wean Hall', short: 'Wean', start: 'xb', fatigue: true,
        intro: 'Wean Hall, but not the Wean you know. The floor numbers are wrong, or missing. The corridors are longer on the inside than the outside.',
        setup: function () {
            E.flag('wmap', E.shuffle(['X', 'Y', '6']));
            E.flag('problem', E.rnd(PROBLEMS.length));
            E.flag('wfloor', 'X');
            E.putIn('y5:lostfound', ['glove', 'calculator', 'keycard', 'exams']);
        },
        hints: [
            '…you haven\'t slept in a very long time.',
            '…some problems are only solved in your sleep. One of them is waiting for you on floor 6.',
            '…the floor under the blackboard on 6 is calling to you. The lost-and-found on Y might get you up there.',
            '…you should find the blackboard on floor 6 and lie down.'
        ],
        questCount: [1, 2],
        quests: {
            final: { rooms: ['xh'],
                     prompt: 'Rows of students are bent over exam papers in the lecture hall. A proctor looks up at you and taps the clock. Did you forget that you have a final?',
                     ok: /\b(take|sit|write|do|start|begin)\b.*\b(final|exam|test)\b|^(sit down|take a seat|sit)$/,
                     win: 'You take a seat. The questions are all about Markov chains, strangely. You finish just as the proctor calls time, and you think you did fine.',
                     lose: 'You walk out on your own final. Somewhere, a grade is entered as zero. The lights go out, one corridor at a time.' },
            fire: evacQuest(['x1', 'x2', 'xn', 'y1', 'y2', 'xv', 'xd'],
                'A fire alarm starts blaring. Strobe lights flash down the corridor.',
                /\b(leave|evacuate|exit|get out|go out|outside|run out)\b/,
                'You hurry to the nearest exit and out into the cold with everyone else.',
                'You ignore a fire alarm. Smoke, or fog, fills the corridor, and everything goes dark.',
                'wout', 'x1', 'The alarm stops. The guard waves everyone back inside ("go in").',
                '"Not until the all-clear," the guard says.'),
            advisor: { rooms: ['y1', 'ya', 'x2', 'y2'],
                       prompt: 'Your advisor appears out of the gloom, holding a stack of papers. "Ah, there you are. Got a minute to talk about your proof?"',
                       ok: /\b(talk|yes|sure|discuss|listen|answer|ok|okay|follow|show)\b/,
                       win: 'You talk for what feels like an hour. They find a gap in Lemma 3, fix it for you, and vanish down the corridor. You feel strangely encouraged.',
                       lose: 'You walk past your advisor without a word. They sigh, deeply. The lights go out.' }
        }
    }, {
        name: 'The Tidal Town', short: 'Tidal Town', start: 't_pier',
        intro: 'You wake up on a wooden pier, in a seaside town you have never seen. The air smells of salt. There are two moons in the sky. Nobody here has heard of CMU.',
        setup: function () {
            E.flag('tideOff', E.rnd(16));   // you wake up at a random point of the tide
            E.flag('stock', ['ticket', 'shoes']);
            E.flag('price', { ticket: 5 + E.rnd(2), shoes: 4 + E.rnd(2) });
            E.flag('patience', 3);
            E.flag('refuse', 0);
            E.place('t_beach', 'shell'); E.place('t_beach', 'glass');
            E.putIn('t_clock:bin', ['watch']);
            E.place('t_boathouse', 'compass');
            E.place('t_caves', 'starlight');
            E.putIn('t_lhtop:logbook', ['ticket']);
        },
        tick: function () {
            var p = phase(), room = E.room().id;
            if (p === 0) E.say('The tide is all the way out. Low water.', 'warn');
            if (p === 5) E.say('The tide turns. The water starts to rise.', 'warn');
            if (p === 8) E.say('High water. Somewhere a ferry horn sounds.', 'warn');
            if (p === 13) E.say('The tide turns and starts to fall.', 'warn');
            if (room === 't_causeway') {
                if (p >= 8 && p <= 12) return E.fail('The sea closes over the causeway. You are swept off your feet, and the dream goes dark and cold.');
                if (p >= 5) E.say('Water is lapping at your shoes. It is rising fast.', 'warn');
            }
            if (room === 't_caves') {
                if (p >= 8 && p <= 12) return E.fail('The cave fills with water. The tidepools glow brighter and brighter, and then nothing.');
                if (p >= 5) E.say('Water is pouring into the cave.', 'warn');
            }
        },
        status: function () { var t = tide(), nx = tideNext(); return 'Tide <b>' + t + ' ' + TIDE_ICON[t] + '</b> · ' + nx.what + ' in ' + nx.turns; },
        hints: [
            '…you don\'t belong in this town. You are supposed to be somewhere tonight.',
            '…the boats only come when the water is high. The lighthouse keeper left something behind in the logbook.',
            '…the Merchant counts in shine, and will tell you what each of your things is worth. You\'ll want the dance shoes on that stall.',
            '…you should get a ferry ticket, any way you can, and board the ferry at the pier at high water.'
        ],
        questCount: [2, 3],
        quests: {
            kite: { rooms: ['t_pier', 't_lamp', 't_harbor'],
                    prompt: 'A child tugs your sleeve and points up: their kite is tangled in a lamp, high above.',
                    ok: /\b(kite|climb|help|untangle|reach|lamp|free)\b/,
                    win: function () {
                        var s = 'You climb, untangle the kite and hand it down. ';
                        if (!E.has('flower')) { E.give('flower', true); s += 'The child gives you a paper flower in return.'; } else s += 'The child runs off, beaming.';
                        return s;
                    },
                    lose: 'The child\'s face crumples. The whole town turns to stare at you, and the dream goes dark.' },
            bell: evacQuest(['t_square', 't_harbor', 't_lamp', 't_fish', 't_clock', 't_boathouse'],
                'The tide bell starts ringing, deep and urgent. People hurry uphill. "High ground!" someone shouts.',
                /\b(climb|hill|high ground|uphill|run|follow|north|go up)\b/,
                'You run with the crowd, up the hill path to the hilltop.',
                'You stay where you are. The bell stops. A wave the size of the sky rises over the rooftops.',
                't_hilltop', 't_square', 'The bell falls silent. People start drifting back down to the square ("go down").',
                'The bell is still ringing. Nobody is going back down yet.'),
            fish: { rooms: ['t_fish'], can: function () { return tide() === 'low'; },
                    prompt: 'The fishmonger beams and holds out a skewer. "Today\'s catch! You\'ll taste it, yes?"',
                    ok: /\b(taste|eat|try|yes|accept|sure|take|bite)\b/,
                    win: 'It tastes like the sea and, faintly, like starlight. The fishmonger claps you on the back.',
                    lose: 'You refuse the fishmonger. The whole market goes silent. One by one, the lanterns go out.' }
        }
    }, {
        name: 'Hilbert\'s Hotel', short: 'Hotel', start: 'h_dock',
        intro: 'The ferry docks at a grand hotel on an endless shore. The social is tonight, in the hotel ballroom. Your invitation names the room you\'re staying in.',
        setup: function () {
            var ops = E.shuffle([0, 1, 2, 3]).slice(0, 3);
            E.flag('ops', ops);
            var room0 = 1 + E.rnd(7);   // 7 is the largest start that keeps every room under 40
            E.flag('room0', room0);
            E.flag('myroom', room0);
            E.flag('wrong', 0);
            E.flag('notes', ['Invitation: "Guest of Room ' + room0 + '".']);
            var first = 9 + E.rnd(6);
            E.flag('coachAt', [first, first + 11 + E.rnd(6), first + 22 + E.rnd(10)]);
            E.flag('lever', 0);
            E.flag('levermap', E.shuffle([0, 1, 2]));
            E.flag('lfloor', 0);
            E.flag('door', Math.random() < 0.5 ? 'left' : 'right');
            E.flag('liar', Math.random() < 0.5 ? 'left' : 'right');
            E.flag('asked', false);
            E.putIn('h_myroom:bag', [E.G().role === 'lead' ? 'jacket' : 'shawl']);
            E.place('h_myroom', 'bkey');
        },
        tick: function () {
            var k = coaches().indexOf(E.st());
            if (k < 0) return;
            var op = OPS[E.flag('ops')[k]];
            E.flag('myroom', op.f(E.flag('myroom')));
            E.flag('notes').push('Coach ' + (k + 1) + ': everyone moved from room ' + op.t + '.');
            E.say('A coach pulls up outside, packed with new guests. The loudspeaker chimes: "Will every guest kindly move from room ' + op.t +
                '. Thank you." (Noted in your notebook.)', 'announce');
        },
        act: function (c) {
            if (!/\broom \d+/.test(c.n) || /^h_f/.test(E.room().id)) return false;
            E.say('The guest rooms are upstairs, along the corridors on floors 1 to 4.');
            return true;
        },
        status: function () {
            var n = coaches().filter(function (t) { return E.st() >= t; }).length;
            return 'Coaches <b>' + n + '/' + coaches().length + '</b> · Wrong rooms <b>' + (E.flag('wrong') || 0) + '/3</b>';
        },
        hints: [
            '…the concierge in the lobby knows where you belong.',
            '…the ballroom key is in your room, and the ballroom is on the Mezzanine. Only the lift goes there.',
            '…the lift\'s lever changes where it tends to go. Pay attention to where each setting takes you.',
            '…the key opens both doors on the Mezzanine, but only one leads to the music. The twins know which, and one well-chosen question is enough.'
        ],
        questCount: [3, 4],
        quests: {
            keyreturn: { rooms: ['h_f1', 'h_f2', 'h_f3', 'h_f4'],
                         prompt: function () {
                             var k = 1 + E.rnd(9);
                             E.flag('qkey', 2 * k + 1);
                             return 'A guest in a nightcap rushes past and drops a key tagged "Room ' + k + '". "Oh no, that was my room before the coach! Everyone moved from room n to room 2n+1!" And they\'re gone. Return the key to their new room.';
                         },
                         ok: function (c) { var m = c.n.match(/\b(\d+)\b/); return !!m && +m[1] === E.flag('qkey'); },
                         win: function () { return 'You slip the key under the door of room ' + E.flag('qkey') + '. A sleepy "thank you" drifts out.'; },
                         lose: 'You lose track of the key, and of yourself. The corridor grows longer and longer, and the lights go out.' },
            drill: evacQuest(['h_lobby', 'h_bar', 'h_lifthall', 'h_f1', 'h_f2'],
                'A bell clangs: "FIRE DRILL. All guests, take the stairs to the lobby and out to the garden."',
                /\b(stair|stairs|lobby|garden|evacuate|leave|exit|out|outside)\b/,
                'You join the stream of guests in dressing gowns down the stairs, through the lobby and out into the garden.',
                'You ignore the drill. The hotel quietly erases you from the guest list.',
                'h_garden', 'h_lobby', 'The drill is over. Guests shuffle back inside ("go in").',
                'A marshal in a cap: "Not until the drill is over, guest."'),
            piano: { rooms: ['h_bar'],
                     prompt: 'The pianist stops mid-phrase, stands, stretches, and points at you. "Finish the tune for me? Just the last eight bars."',
                     ok: /\b(play|piano|finish|sit|yes|sure|ok|okay)\b/,
                     win: function () {
                         var s = 'You sit down and find the chords: a ii–V–I, then a turnaround, and you land it. A small crowd applauds. ';
                         if (!E.has('flower')) { E.give('flower', true); s += 'Someone tucks a paper flower into your pocket.'; }
                         return s;
                     },
                     lose: 'You walk away from the piano. The music stops everywhere in the hotel at once, and doesn\'t start again.' },
            tennis: { rooms: ['h_court', 'h_garden'],
                      prompt: 'Someone in tennis whites tosses you a racket. "One set before the dance?"',
                      ok: /\b(play|tennis|accept|yes|serve|catch|swing|sure|ok|okay)\b/,
                      win: 'You lose 6–4, but it\'s the best tennis you\'ve ever played, and in a dream, that counts.',
                      lose: 'The racket clatters to the ground. The floodlights go out, one by one.' },
            luggage: { rooms: ['h_steps', 'h_dock'],
                       prompt: 'A coach driver is struggling with a mountain of suitcases. "Give us a hand?"',
                       ok: /\b(help|carry|lift|yes|sure|take|grab|ok|okay)\b/,
                       win: 'You carry suitcases until your arms ache. The driver tips an invisible cap.',
                       lose: 'The suitcases topple onto you, endlessly, and the dream goes dark.' }
        }
    }, {
        name: 'The Social', short: 'Social', start: 's_foyer',
        intro: 'The ballroom doors swing shut behind you. Music, warm light, the smell of floor polish. Tonight there is a social, and you are, somehow, on the guest list.',
        setup: function () { E.flag('glance', null); },
        tick: social,
        hints: [
            '…a mirror would tell you the truth about how you look.',
            '…when someone glances your way, you should ask them to dance.',
            '…"ask her to dance", "ask him to dance", "ask them to dance", or use their name. But only while they\'re looking at you.',
            '…you should change into your best things in the powder room before you ask anyone.'
        ],
        questCount: [0, 0], quests: {}
    }];

    var ROLES = {
        lead: { name: 'Lead', blurb: 'You lead the dance: in the ballroom you choose every step. Along the way, look out for a dress shirt, a jacket, a tie.' },
        follow: { name: 'Follow', blurb: 'You follow the dance: in the ballroom you read your partner\'s lead. Along the way, look out for a dress, a shawl, hair pins.' }
    };

    return { ITEMS: ITEMS, ROOMS: ROOMS, STAGES: STAGES, SPOTS: SPOTS, GEAR: GEAR, ROLES: ROLES };
};

if (typeof module !== 'undefined' && module.exports) module.exports = AH_WORLD;
