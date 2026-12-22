/* Countably Many Steps: the world. Places, things and people, as data.
   The engine (/assets/js/cms.js) reads window.CMS_WORLD.

   Coordinates: north is y + 1, east is x + 1. Players never see them.
   Text may use `code` for commands and *em* for emphasis. */
(function () {
    'use strict';

    /* --- Stage 0: the beginning ------------------------------------------ */

    var intro = [
        'After a full day of work, you decide to go and eat something good for dinner. Not something quick, not leftovers: something good.',
        'You find a small place a few streets away, the kind with steamed-up windows and a handwritten menu. You order a little more than you need, and eat slowly while the street outside turns blue.',
        'When you finish, you don\'t go straight home. The air is cool and the evening feels unfinished, so you wander around near the restaurant a little longer. Past the bus stop. Past a shop you have never noticed. Around a corner you don\'t usually turn.',
        'There, set into the wall, is a screen. On it, a face drawn in a few green lines. Below it, on a narrow shelf, a keyboard. It looks like you could talk to it.',
        'Before you can type anything, the face blinks, and the screen talks first:'
    ];

    var src = [
        '#include <stdio.h>',
        '#include <string.h>',
        '',
        'void reply(const char *line);',
        'void next_stage(void);',
        '',
        'int main(void) {',
        '    char line[256];',
        '    printf("Hey, my name is OTTO, how are you doing?\\n");',
        '    while (printf("You typed: "), fgets(line, sizeof line, stdin)) {',
        '        if (strstr(line, "next level") || strstr(line, "next stage"))',
        '            next_stage();',
        '        reply(line);',
        '    }',
        '    return 0;',
        '}',
        '',
        'void reply(const char *line) {',
        '    /* TODO: copy the if statements back in from my notebook */',
        '    printf("Oh yeah.\\n");',
        '}'
    ].join('\n');

    /* --- Stage 1: The Street --------------------------------------------- */
    // The city is the 20 blocks [-2,2] x [-3,0]. Every thing is examinable;
    // `item` marks the ones you can pick up. None of them matter.

    var city = {
        '-2,0': { name: 'The Paramount Lux',
            desc: 'An old cinema with a marquee of yellow bulbs, half of them dead. The ticket booth is empty, but a film is clearly playing: you can hear an orchestra swelling through the doors.',
            things: [
                { n: ['marquee', 'bulbs', 'sign'], d: 'TONIGHT: A TRIPLE FEATURE. The titles are missing letters: "THE HALT NG PROBL M", "TWELVE ANGRY M CHINES", "SINGIN\' IN THE R  N".' },
                { n: ['booth', 'ticket booth'], d: 'A glass booth with a brass speaking grille. A paper sign says BACK IN 5 MIN. The paper is yellow with age.' },
                { n: ['doors', 'door'], d: 'Locked. The music behind them doesn\'t seem to come any closer when you press your ear to them.' },
                { n: ['ticket stub', 'stub', 'ticket'], d: 'A torn ticket stub: ADMIT ONE, ROW ∞, SEAT 1.', item: 'ticket stub' }
            ] },
        '-1,0': { name: 'Bit Parlor',
            desc: 'An arcade glowing in a dozen colors. Cabinets chirp and boom to nobody. Near the door, a claw machine full of plush owls; at the back, a tower defense cabinet with a long high-score table.',
            things: [
                { n: ['tower defense', 'cabinet', 'cabinets', 'high score', 'table', 'scores'], d: 'TOWER DEFENSE \'89. The high-score table has one name in every slot, and every score is 999999.' },
                { n: ['claw machine', 'claw', 'owls', 'owl'], d: 'The owls stare back. A handwritten sign: THE CLAW IS FAIR (ON AVERAGE).' },
                { n: ['token', 'coin'], d: 'A brass arcade token stamped with a tiny rook. It\'s on the floor by the door.', item: 'arcade token' }
            ] },
        '0,0': { name: 'An intersection',
            desc: 'Four roads meet under a traffic light that blinks yellow, over and over, for no traffic. East, west and south, the city: shop signs, streetlights, the hum of somewhere busy. To the north the road leaves the lights behind and runs on into the dark.',
            things: [
                { n: ['traffic light', 'light'], d: 'Blink. Blink. Blink. It has been doing this for a while.' },
                { n: ['lamppost', 'lamp', 'streetlight'], d: 'An ordinary lamppost. Someone has stuck a sticker on it: a small drawing of a footprint.' },
                { n: ['sign', 'signpost', 'road sign'], d: 'A signpost with four arms. CINEMA, ARCADE ←. NOODLES, DANCE →. DOWNTOWN ↓. The arm pointing north is blank.' },
                { n: ['sky', 'stars'], d: 'Dark, and no stars at all. It feels like the sky is listening.' }
            ] },
        '1,0': { name: 'Noodle Theorem',
            desc: 'A tiny ramen shop, all steam and yellow light. Six stools at a counter; a cook stirring a pot that must be as old as the building. The menu is painted on wooden boards over the counter.',
            things: [
                { n: ['menu', 'boards'], d: 'SHOYU. MISO. TONKOTSU. And at the very end: LEMMA (ask the chef). Every price ends in .99.' },
                { n: ['cook', 'chef'], d: 'The cook nods at you without looking up. "Kitchen\'s closing," they say, "in about twenty years."' },
                { n: ['pot', 'broth'], d: 'Broth that has been simmering, as far as you can tell, since before you were born. It smells wonderful.' },
                { n: ['chopsticks'], d: 'A pair of disposable chopsticks, still in their paper sleeve.', item: 'chopsticks' }
            ] },
        '2,0': { name: 'Rise & Fall Dance Studio',
            desc: 'A dance studio behind a long glass front. Mirrors cover the far wall, a ballet barre runs along the side, and the floor shines like it has just been waxed. The lights are on but the room is empty.',
            things: [
                { n: ['schedule', 'door', 'timetable'], d: 'A schedule taped to the door. MON: Waltz. TUE: Rumba. WED: Swing. THU: Mambo. FRI: Social (everyone welcome!). SAT and SUN: "We are also people."' },
                { n: ['mirror', 'mirrors'], d: 'Your reflection looks back at you, a little tired, standing in a city you don\'t remember walking into.' },
                { n: ['barre'], d: 'Polished smooth by a thousand hands.' },
                { n: ['hair tie', 'tie'], d: 'A black hair tie, forgotten on the step.', item: 'hair tie' }
            ] },
        '-2,-1': { name: 'PrintQueue',
            desc: 'A twenty-four-hour printing center. Every printer is blinking an error. A queue display over the counter reads JOB 1 OF ∞.',
            things: [
                { n: ['printer', 'printers'], d: 'PC LOAD LETTER, says one. PAPER JAM IN TRAY 7, says another. There is no tray 7.' },
                { n: ['display', 'queue', 'screen'], d: 'JOB 1 OF ∞. ESTIMATED WAIT: YES.' },
                { n: ['flyer', 'flyers', 'misprint'], d: 'A misprinted flyer. All you can read is "SOCIAL TONIGHT" and a smear that might be an address.', item: 'misprinted flyer' },
                { n: ['stapler'], d: 'Chained to the counter. Someone really loves this stapler.' }
            ] },
        '-1,-1': { name: 'Pigeon Park',
            desc: 'A small square park with a dry fountain in the middle and a stone chess table under a tree. Pigeons patrol the paths in no particular pattern.',
            things: [
                { n: ['chess', 'chess table', 'table', 'board', 'pieces'], d: 'A game in progress, abandoned. White to move. Someone has written "mate in 2?" on a napkin and weighed it down with a captured knight.' },
                { n: ['fountain'], d: 'Dry. A few coins at the bottom, all of them tails up.' },
                { n: ['pigeons', 'pigeon'], d: 'They are definitely doing a random walk. In two dimensions, they will come back to where they started. Eventually.' },
                { n: ['napkin'], d: '"mate in 2?" Under it, in different handwriting: "no."', item: 'napkin' }
            ] },
        '0,-1': { name: 'Ansatz & Partners',
            desc: 'The lobby of a glass office tower. A revolving door turns slowly by itself. Behind the security desk, a guard sleeps with their hat over their face. The elevators have OUT OF ORDER signs.',
            things: [
                { n: ['guard', 'security'], d: 'Sound asleep. On the desk in front of them, a crossword with every square filled in with the letter E.' },
                { n: ['elevator', 'elevators'], d: 'OUT OF ORDER. Underneath, smaller: "Out of order? Then which order?"' },
                { n: ['revolving door', 'door'], d: 'It turns at exactly one revolution per minute.' },
                { n: ['badge', 'visitor badge'], d: 'A blank visitor badge on a lanyard.', item: 'visitor badge' }
            ] },
        '1,-1': { name: 'The Blue Seventh',
            desc: 'A jazz club, down three steps from the street. Through the window: a battered upright piano, a double bass leaning against the wall, small round tables with candles. Nobody is playing, but the room looks like it is waiting for someone.',
            things: [
                { n: ['piano', 'upright'], d: 'An upright piano with one sticky key, the F♯ above middle C. Every jazz club piano has one.' },
                { n: ['chalkboard', 'board', 'sign'], d: 'JAM SESSION TONIGHT. BRING YOUR ii–V–I. NO SHEET MUSIC, NO EGO.' },
                { n: ['bass', 'double bass'], d: 'A double bass with a sticker on it: THIS MACHINE SWINGS.' },
                { n: ['set list', 'setlist', 'list'], d: 'A crumpled set list: Autumn Leaves, Blue Bossa, Giant Steps (??), Autumn Leaves again.', item: 'set list' }
            ] },
        '2,-1': { name: 'Spin Cycle Laundromat',
            desc: 'Rows of washers and dryers under flat white light. Two dryers spin with nothing in them. A vending machine hums in the corner.',
            things: [
                { n: ['dryer', 'dryers', 'washer', 'washers'], d: 'Spinning empty, in perfect sync.' },
                { n: ['vending machine', 'machine'], d: 'Every slot has the same snack: a bag of chips labeled "PROOF LEFT TO THE READER".' },
                { n: ['sock'], d: 'A single sock. Its partner is somewhere else in the universe.', item: 'single sock' }
            ] },
        '-2,-2': { name: 'Second Edition Books',
            desc: 'A secondhand bookshop with books stacked floor to ceiling. A gray cat sleeps on the counter on top of a pile of encyclopedias. In the window, a boxed set of very thick volumes with a hand-lettered card.',
            things: [
                { n: ['window', 'volumes', 'boxed set', 'set', 'card'], d: 'THE ART OF COMPUTER PROGRAMMING. The card reads: "Complete set! (So far.)"' },
                { n: ['cat'], d: 'The cat opens one eye, decides you are not interesting, and closes it.' },
                { n: ['bin', 'bargain bin'], d: 'A bargain bin of paperbacks, a dollar each.' },
                { n: ['paperback', 'book'], d: 'A paperback called *Gödel, Escher, Bach, and Also Lunch*.', item: 'paperback' }
            ] },
        '-1,-2': { name: 'Tennis courts',
            desc: 'Two fenced tennis courts, lights off. The nets sag a little in the middle. Somebody has left a ball on the baseline.',
            things: [
                { n: ['net', 'nets'], d: 'Sagging. A sign on the fence: COURTS OPEN DAWN TO DUSK. It is neither.' },
                { n: ['fence'], d: 'Chain-link, with a gap just big enough to squeeze through. You don\'t.' },
                { n: ['ball', 'tennis ball'], d: 'A tennis ball, a bit fuzzy, a bit flat.', item: 'tennis ball' }
            ] },
        '0,-2': { name: 'A bus stop',
            desc: 'A bus shelter with a bench and a lit timetable. A map of the city is mounted on the side wall under scratched plastic.',
            things: [
                { n: ['timetable', 'schedule'], d: 'Bus 1 arrives at 1:00. Bus 2 at 1:30. Bus 3 at 1:45. Bus 4 at 1:52. The times keep halving. The last line says "Bus ∞: 2:00".' },
                { n: ['map', 'city map'], d: 'A map of twenty city blocks, five across and four down. North of the top-middle intersection, the map is just blank paper, as if the mapmaker had run out of interest.' },
                { n: ['bench'], d: 'Wooden slats, carved with initials and one small equation: P ≟ NP.' }
            ] },
        '1,-2': { name: 'Morning Bakery',
            desc: 'A bakery, closed for the night. The display case still holds a few pastries under a cloth, and the whole block smells of bread.',
            things: [
                { n: ['pastries', 'pastry', 'case', 'display'], d: 'Croissants, a few pains au chocolat, and something labeled "Klein bottle bun (no inside)".' },
                { n: ['receipt'], d: 'A receipt stuck to the door: 1 BAGUETTE, 1 BAGUETTE, 1 BAGUETTE. TOTAL: A LOT OF BAGUETTE.', item: 'receipt' }
            ] },
        '2,-2': { name: 'Turner Hardware',
            desc: 'A hardware store with a key-cutting machine in the window and a wall of blank keys behind it, rows and rows of them.',
            things: [
                { n: ['keys', 'wall', 'blank keys'], d: 'Hundreds of uncut keys, each on its own hook.' },
                { n: ['machine', 'key cutter'], d: 'The key cutter is still warm.' },
                { n: ['key'], d: 'A freshly cut key on the counter. It doesn\'t look like it fits anything in this city.', item: 'key' }
            ] },
        '-2,-3': { name: 'Canal bridge',
            desc: 'A small iron bridge over a dark canal. The railings are crowded with padlocks. The water moves very slowly, and the streetlights wobble in it.',
            things: [
                { n: ['padlocks', 'locks', 'padlock'], d: 'Hundreds of padlocks, many with initials. One just says "x + y".' },
                { n: ['canal', 'water'], d: 'Black and slow. Not somewhere you want to go.' },
                { n: ['coin', 'penny'], d: 'A penny on the railing, as if someone almost threw it.', item: 'penny' }
            ] },
        '-1,-3': { name: 'Central Station',
            desc: 'A railway station with a big split-flap departure board. Every train on it is DELAYED. The waiting room is warm and empty.',
            things: [
                { n: ['board', 'departure board', 'departures'], d: 'The flaps clatter and settle: 23:59 DELAYED. 23:59 DELAYED. 23:59 DELAYED.' },
                { n: ['ticket machine', 'machine'], d: 'Choose a destination: [ ANYWHERE ] [ ELSEWHERE ]. Both buttons are sold out.' },
                { n: ['clock'], d: 'The station clock says 23:59, and the second hand stutters on the 59.' }
            ] },
        '0,-3': { name: 'Night market',
            desc: 'A street of food stalls under strings of paper lanterns. Skewers on charcoal, dumplings in bamboo steamers, a stall selling only mangoes. It\'s busy, but nobody looks at you.',
            things: [
                { n: ['stalls', 'stall', 'food', 'skewers', 'dumplings'], d: 'It all smells incredible, and you just ate. A tragedy.' },
                { n: ['mangoes', 'mango'], d: 'The mango seller is asleep sitting up.' },
                { n: ['lantern', 'lanterns'], d: 'A small folded paper lantern, the kind they hand out for free.', item: 'paper lantern' }
            ] },
        '1,-3': { name: 'City museum',
            desc: 'A stone museum with tall columns, closed for the night. A banner hangs between the columns.',
            things: [
                { n: ['banner'], d: 'NOW SHOWING: A HISTORY OF ZERO. (Nothing to see.)' },
                { n: ['columns', 'column'], d: 'Six columns. Or five; you lose count.' },
                { n: ['statue'], d: 'A bronze statue of someone thinking very hard about something.' }
            ] },
        '2,-3': { name: 'Parking garage',
            desc: 'A concrete parking garage. The ramp spirals up out of sight. Somewhere upstairs, a car alarm goes on and on.',
            things: [
                { n: ['ramp'], d: 'You count the levels as they wind up: 1, 2, 3, and then you lose track.' },
                { n: ['alarm', 'car'], d: 'Whoop whoop whoop. Nobody comes.' },
                { n: ['parking ticket', 'ticket'], d: 'A parking ticket. The fine is listed as "one step".', item: 'parking ticket' }
            ] }
    };

    // Most blocks connect to all four neighbors. These cardinal roads are
    // missing, and a few diagonal ones are added.
    var cityNoRoad = ['2,0|2,-1', '-2,-2|-2,-3', '1,-2|1,-3', '-1,0|-1,-1'];
    var cityDiagonal = ['-1,-1|-2,-2', '1,-1|2,-2', '-1,-3|0,-2', '0,-1|-1,0'];

    var north = {
        '0,1': 'You walk and walk. There is nothing out here but plants and long grass on both sides of the road, black against the darker sky. The noise of the city drops away behind you. It\'s a little scary, and you start to wonder whether this is the right way. The path only goes north and south.',
        '0,2': 'You keep walking. The grass is taller here, almost shoulder high, and it moves even though you feel no wind. Something rustles just out of sight. When you look back, you can\'t see the city lights anymore. The doubt is louder now: nobody builds a road to nowhere, do they? The path still only goes north and south.'
    };

    var door = [
        'The road ends at a door.',
        'Not a building: just a door, standing in the grass by itself in a plain wooden frame. Before you can reach for the handle, it swings open on its own, without a sound.',
        'Light pours out. White, and total. It fills the frame, then the road, then your eyes. You raise a hand, but there\'s nothing to shade against: the white is in front of you and behind you and on the inside of your eyelids. The rustle of the grass goes away. Then the feeling of the road under your feet.',
        'For a moment you\'re nowhere at all. It\'s oddly calm.'
    ];

    // Interaction n gets hint k: n = 40, 80, 120, ... get `xyzzy`; n = 60, 100,
    // 140, ... get the next line here, each a little clearer than the last.
    var cityHints = [
        'You have a sense that you have something else to do instead of wandering around in the city.',
        'You have a feeling that nothing in these blocks is waiting for you. Whatever is, it isn\'t in the city.',
        'You keep thinking about the intersection where you woke up. One of its roads didn\'t lead into the city.',
        'The road north of the intersection. It\'s dark and it feels wrong, but maybe that\'s the point. Don\'t think too much.',
        'Go back to the intersection (`xyzzy`), then walk north, north, and north again.'
    ];

    /* --- Stage 2: The Market at Noon ------------------------------------- */
    // A square of streets, [-2,2] x [-2,2], walkable in all 8 directions.

    var marketStart = [
        'You blink.',
        'It\'s noon. The sky is high and bright, and you\'re standing by a fountain in the middle of a wide square paved with warm stone. Shops are scattered around it at odd distances, each decorated as if it were trying to win a contest: some a step away, some further, in every direction.',
        'You have a blurry memory that you should buy a pair of dance shoes. You don\'t know why. You aren\'t sure you even dance. But the thought is very clear, the way thoughts are in dreams.'
    ];

    var shops = {
        '2,0': { game: 'nim', name: 'The Last Coin',
            front: 'A narrow shop with a coin-shaped sign that turns slowly in the breeze. Through the bow window, towers of coins stand on velvet, sorted by no system you can see. The door is open.',
            owner: 'the numismatist',
            inside: 'Inside, everything ticks: clocks, scales, the slow drip of a coffee maker. An old numismatist in fingerless gloves looks up from a magnifying glass. Behind the counter, on a hook, hangs a pair of dance shoes.' },
        '1,2': { game: 'chomp', name: 'Cacao & Co.',
            front: 'A chocolatier painted the color of dark chocolate, with gold lettering and a window full of chocolate sculptures: a swan, a bicycle, a perfect icosahedron. The door is open, and the smell alone is worth the walk.',
            owner: 'the chocolatier',
            inside: 'It\'s cool inside, and everything gleams. The chocolatier, in a spotless white apron, is tempering chocolate on a marble slab. On a shelf behind them, between two truffle boxes, sits a pair of dance shoes.' },
        '-1,-1': { game: 'mastermind', name: 'Lace & Eyelet',
            front: 'A shop hung with ribbons and lace that ripple in the doorway like a curtain. Spools of shoelaces in every color fill the window. The door is open.',
            owner: 'the lacemaker',
            inside: 'Spools everywhere. Red, orange, yellow, green, blue, purple. The lacemaker sits at a wooden loom, working without looking. On the counter is a pair of dance shoes with no laces in them yet.' },
        '0,1': { game: 'queen', name: 'Rook & Queen',
            front: 'An antique shop full of chess sets. In the window, a giant wooden queen stands on a board, staring meaningfully at one corner. The door is open.',
            owner: 'the chess dealer',
            inside: 'Chessboards on every surface, every game half-finished. The chess dealer, in a tweed jacket, is polishing a bishop. On top of a grandfather clock sits a pair of dance shoes.' },
        '-1,1': { game: 'notakto', name: 'The Cross Stitch',
            front: 'An embroidery shop. Every sampler in the window is stitched entirely in little x\'s: x-shaped flowers, x-shaped birds, an x-shaped sunset. The door is open.',
            owner: 'the embroiderer',
            inside: 'Hoops and threads everywhere. The embroiderer, with three needles stuck in their sleeve, is stitching without looking down. A pair of dance shoes hangs on the wall, embroidered with tiny x\'s.' },
        '1,-1': { game: 'lights', name: 'Lumen Lamps',
            front: 'A lamp shop with every lamp switched on at once, even at noon. Through the window you can see a big square panel of lamps, some lit and some not. The door is open.',
            owner: 'the lamplighter',
            inside: 'It\'s warm in here, and very bright. The lamplighter, in welding goggles pushed up on their forehead, is rewiring a chandelier. On a hook next to the switchboard hangs a pair of dance shoes.' },
        '0,-2': { game: 'boxes', name: 'Box & Bow',
            front: 'A gift-wrapping shop. The window is stacked with boxes, every one tied with a ribbon, and the ribbons all line up into a neat grid. The door is open.',
            owner: 'the box maker',
            inside: 'Rolls of ribbon on every wall, and a long table covered in pins. The box maker, with a pencil behind each ear, is measuring a ribbon twice. On the table sits a pair of dance shoes, in a box with no lid.' },
        '-2,0': { closed: true, name: 'Superposition Curios',
            front: 'A curiosity shop whose door sign says OPEN on one side and CLOSED on the other. It is hanging edgewise. When you look straight at it, it settles on CLOSED.' }
    };

    // Plain squares, keyed by position; anything not listed gets a line from `streets`.
    var streets = [
        'Warm paving stones and a long blue awning. A street musician is tuning a guitar and never starting.',
        'A stretch of cobblestones with planters full of red geraniums. A cat suns itself on a windowsill.',
        'A quiet corner with a bench and a drinking fountain. Bunting zigzags between the lampposts overhead.',
        'An open stretch of the square. Pigeons, sunlight, and the distant sound of the fountain.',
        'A little stairway down to a lower terrace and back up again, for no reason except that it looks nice.',
        'A row of empty market stalls with striped roofs, waiting for a market day.'
    ];

    var marketEdge = 'The square ends here. Beyond it, the streets fade into a bright haze that you somehow know not to walk into.';

    var marketLook = 'From the fountain you can see shop signs all around the square, each one stranger than the last.';

    /* --- Stage 3: The Hotel ---------------------------------------------- */

    // A group either fits (countable) or doesn't. `room` is what the
    // announcement says after you give them keys.
    var groups = [
        { c: true, t: 'A tired traveler with one small suitcase.',
          room: 'May I have everyone in room n move to room n + 1? Our new guest will take room 1.' },
        { c: true, t: 'A family of {k}, with a dog that is technically not allowed.', k: [3, 7],
          room: 'May I have everyone in room n move to room n + {k}? The family will take rooms 1 to {k}.' },
        { c: true, t: 'A bus of {k} people from a chess club, still arguing about an opening.', k: [20, 60],
          room: 'May I have everyone in room n move to room n + {k}? Our new guests will take rooms 1 to {k}.' },
        { c: true, t: 'A bus with infinitely many seats, numbered 1, 2, 3, and so on, with someone in every seat.',
          room: 'May I have everyone in room n move to room 2n? The passenger in seat k will take room 2k − 1.' },
        { c: true, t: 'Infinitely many buses, bus 1, bus 2, bus 3, and so on. Each one has infinitely many passengers, in seats 1, 2, 3, and so on.',
          room: 'May I have everyone in room n move to room 2ⁿ? The passenger in seat s of bus b will take room pˢ, where p is the b-th odd prime.' },
        { c: true, t: 'A bus whose passengers are numbered by the rational numbers between 0 and 1. Every rational number in [0, 1] is the number of exactly one passenger.',
          room: 'May I have everyone in room n move to room 2n? Newcomers, please line up in order of denominator: 0, 1, 1/2, 1/3, 2/3, 1/4, 3/4, and so on. The k-th in line takes room 2k − 1.' },
        { c: true, t: 'A tour group with one member for every integer: …, −2, −1, 0, 1, 2, …',
          room: 'May I have everyone in room n move to room 2n? Tour members, line up as 0, 1, −1, 2, −2, and so on. The k-th in line takes room 2k − 1.' },
        { c: true, t: 'A programming club with one member for every C program anyone could ever write. Each program is a finite string of characters.',
          room: 'May I have everyone in room n move to room 2n? Programmers, line up by the length of your program, then alphabetically. The k-th in line takes room 2k − 1.' },
        { c: true, t: 'A delegation with one person for each pair of natural numbers (a, b).',
          room: 'May I have everyone in room n move to room 2n? Delegates, line up one diagonal at a time: (1, 1), then (1, 2), (2, 1), then (1, 3), (2, 2), (3, 1), and so on. The k-th in line takes room 2k − 1.' },
        { c: true, t: 'A choir with one singer for every algebraic number: every root of a polynomial with integer coefficients.',
          room: 'May I have everyone in room n move to room 2n? Singers, line up by the size of your polynomial, then by root. The k-th in line takes room 2k − 1.' },
        { c: true, t: 'A school trip with one student for every prime number.',
          room: 'May I have everyone in room n move to room 2n? Students, line up in order: 2, 3, 5, 7, 11, and so on. The k-th in line takes room 2k − 1.' },
        { c: true, t: 'A hiking club with one member for every point with whole-number coordinates on an infinite map: (0, 0), (3, −7), and so on.',
          room: 'May I have everyone in room n move to room 2n? Hikers, line up spiralling out from (0, 0). The k-th in line takes room 2k − 1.' },
        { c: true, t: 'A book club with one member for every finite set of natural numbers.',
          room: 'May I have everyone in room n move to room 2n? Members, write your set in binary, a 1 for each number you contain, and read it as a number. Take that room times two, plus one.' },
        { c: true, t: 'An enormous crowd with one person for every possible game of chess. "Not the good ones," the organizer says. "All of them."',
          room: 'May I have everyone in room n move to room 2n? There are only finitely many chess games, so everyone in the crowd can just count off. The k-th in line takes room 2k − 1.' },
        { c: true, t: 'A coach with one passenger for every number a computer program can print, digit by digit, forever: π, √2, 0.333…, and so on.',
          room: 'May I have everyone in room n move to room 2n? Passengers, line up in the order of the shortest program that prints you. The k-th in line takes room 2k − 1.' },
        { c: true, t: 'A minibus. The driver isn\'t sure how many people are on it, but it\'s definitely somewhere between a million and a billion.',
          room: 'May I have everyone in room n move to room n + N, where N is however many of you there turn out to be? Our new guests take rooms 1 to N.' },
        { c: true, t: 'An empty bus. The driver gets off, looks around, and gets back on.',
          room: 'Nobody needs to move. The empty bus takes no rooms at all, which is the easiest kind of guest.' },
        { c: true, t: 'A choir with one singer for every polynomial with rational coefficients.',
          room: 'May I have everyone in room n move to room 2n? Singers, line up by degree, then by the size of your coefficients. The k-th in line takes room 2k − 1.' },
        { c: false, t: 'A bus where every passenger has an ID number in [0, 1], and every real number in [0, 1] is the ID of exactly one passenger.' },
        { c: false, t: 'A crowd with one person for every point in a square one meter on each side.' },
        { c: false, t: 'A club with one member for every way to color each natural number red or blue.' },
        { c: false, t: 'A group with one guest for every transcendental number: every real number that is not the root of any polynomial with integer coefficients.' },
        { c: false, t: 'A queue with one person for every point of the Cantor set. "It has length zero," the first person in line says. "We\'re basically nothing."' },
        { c: false, t: 'A bus with one passenger for every function from the natural numbers to the natural numbers.' },
        { c: false, t: 'A society with one member for every subset of the rational numbers.' },
        { c: false, t: 'A crowd with one person for every real number.' },
        { c: false, t: 'A parade with one marcher for every infinite sequence of 0s and 1s.' },
        { c: false, t: 'A committee with one member for every subset of the natural numbers.' },
        { c: false, t: 'A bus where each passenger is named by an infinite string of letters, and every infinite string of letters is somebody\'s name.' },
        { c: false, t: 'A group with one guest for every irrational number between 0 and 1.' },
        { c: false, t: 'A bus with one passenger for every real number between 0 and 0.000001. "It\'s a very small range," the driver points out.' },
        { c: false, t: 'A crowd with one person for every point on a circle.' },
        { c: false, t: 'A team with one player for every infinite decimal expansion 0.d₁d₂d₃… .' }
    ];

    /* --- Stage 4: The Ballroom ------------------------------------------- */

    var passersby = [
        'A couple swishes past you on the way to the floor, already counting under their breath.',
        'Someone hurries by with two glasses of water, one for themselves and one for a partner they lost track of.',
        'A pair of beginners walk past, practicing a box step in the air with their hands.',
        'Somebody\'s grandmother glides by, clearly the best dancer in the room.',
        'A group of students from the dance club pass by, laughing about a dip that went wrong.',
        'The band leader walks past, tapping a rhythm on their thigh.'
    ];

    var partners = [
        { name: 'Lena', p: 'her', desc: 'a woman in a green dress, tapping her foot to the band' },
        { name: 'Theo', p: 'him', desc: 'a tall man in a waistcoat, swaying a little to the music' },
        { name: 'Sam', p: 'them', desc: 'someone in a crisp white shirt, watching the floor with a grin' },
        { name: 'Mei', p: 'her', desc: 'a woman with her hair pinned up, dance shoes in one hand' },
        { name: 'Arjun', p: 'him', desc: 'a man in suspenders, mouthing the count along with the band' },
        { name: 'Rowan', p: 'them', desc: 'someone in a velvet jacket, leaning on a pillar by the floor' }
    ];

    // Stage 8: what OTTO says at the end, one line at a time.
    var finale = [
        'Hey. You found the treasure. Congratulations.',
        'It took you {steps} step{s} to get here.',
        'Life is hard sometimes, a lot like this game.',
        'Not every problem has a solution. But the mind that got you through all of this will carry you toward one more often than you think.',
        'So listen: don\'t worry so much.',
        'When the problems pile up, take them one at a time,',
        'and whatever you do, don\'t forget the people around you.',
        'Thank the ones who helped you. Get to know the ones you haven\'t met yet.',
        'Maybe they\'re curious about the same things you are. Maybe they have an idea they haven\'t told anyone yet.',
        'You only get countably many steps in a life. Slow down, and make every one of them count.',
        'And you only get countably many moments with the people around you. Spend them well.'
    ];

    // Stage 7: the forest. Every run reshuffles where things are, but a kind
    // of thing always means the same: animals, drops and stings kill you;
    // people, machines and odd sights don't. ({dir} is filled in.)
    var forest = {
        deadly: [
            { hear: 'You hear something big running through the undergrowth to the {dir}. A leopard, maybe.',
              die: 'You go {dir}, and the running stops. Then it starts again, very close, and very fast.' },
            { hear: 'To the {dir}, the trees stop, and there is only wind and a long way down.',
              die: 'You go {dir}. The ground ends before you expect it to.' },
            { hear: 'A low, angry humming comes from the {dir}. Hornets, a whole nest of them.',
              die: 'You go {dir}, and the humming becomes a roar, and then it is all around you.' },
            { hear: 'Something to the {dir} hisses, long and slow.',
              die: 'You go {dir}. The hissing is right under your foot.' },
            { hear: 'The ground to the {dir} is black and shiny, and it bubbles.',
              die: 'You go {dir}, and the ground takes your feet, then your knees, then everything.' },
            { hear: 'To the {dir}, a bear is scratching its back against a tree. It hasn\'t seen you yet.',
              die: 'You go {dir}. Now it has seen you.' },
            { hear: 'A frayed power cable lies across the path to the {dir}, crackling in the wet leaves.',
              die: 'You go {dir}, and step in the wrong puddle.' },
            { hear: 'The trees to the {dir} are full of crows, all perfectly silent, all looking at you.',
              die: 'You go {dir}. The crows all take off at once, and you can\'t see anything but wings.' }
        ],
        harmless: [
            { hear: 'Someone to the {dir} is shouting that you should go back.',
              go: 'A hiker in a muddy raincoat grabs your arm. "Go back! This forest isn\'t safe!" Then they hurry off before you can answer.' },
            { hear: 'There seems to be a helicopter somewhere to the {dir}. The leaves shiver from its blades.',
              go: 'You reach a clearing just as the helicopter lifts away over the trees. It leaves nothing but flattened grass.' },
            { hear: 'It seems you need to go {dir} to complete a quiz, for no reason at all.',
              go: 'A clipboard is nailed to a tree. QUIZ: What is 7 × 8? You think about it. The clipboard does not say whether you were right.' },
            { hear: 'A radio somewhere to the {dir} is reading out numbers in a calm voice.',
              go: 'The radio is hanging from a branch. "...four, nine, two..." it says. Its battery is almost dead.' },
            { hear: 'To the {dir}, a child\'s voice is counting to a hundred, the way you do in hide and seek.',
              go: 'Nobody is there. The counting has stopped. On a stump, someone has scratched: 97, 98, 99.' },
            { hear: 'A phone is ringing somewhere to the {dir}.',
              go: 'The phone stops ringing the moment you find it, half-buried in leaves. One missed call: Unknown.' },
            { hear: 'Someone to the {dir} is laughing, as if at a very old joke.',
              go: 'An old woman on a log is laughing to herself. She waves at you, and keeps laughing.' },
            { hear: 'A bright orange tent is pitched to the {dir}, unzipped and flapping.',
              go: 'The tent is empty, except for a sleeping bag and a paperback with the last page torn out.' },
            { hear: 'Church bells are ringing to the {dir}, though there can\'t be a church out here.',
              go: 'There is no church, just a set of wind chimes the size of a door, ringing all by itself.' },
            { hear: 'A sign to the {dir} says, in big red letters: TURN BACK.',
              go: 'Underneath, in smaller letters, someone has added: or don\'t, I\'m not your mom.' }
        ],
        // Something you must get away from: move anywhere, right now.
        move: [
            { hear: 'The ground beneath your feet starts to crack!', die: 'You stay where you are. The ground opens, and you fall.' },
            { hear: 'The huge branch right above you creaks, and splinters!', die: 'You stay where you are. The branch comes down.' },
            { hear: 'Something heavy is crashing through the trees, straight toward you!', die: 'You stay where you are. It doesn\'t stop.' }
        ],
        // Something you can only escape one way: go {dir}, right now.
        go: [
            { hear: 'A flash flood is roaring down the valley toward you! The only high ground is to the {dir}!',
              die: 'The water reaches you before you reach the high ground.' },
            { hear: 'Fire is racing through the dry brush around you! The only gap in the smoke is to the {dir}!',
              die: 'The gap in the smoke closes.' },
            { hear: 'A rockslide is coming down the slope! The only shelter is an overhang to the {dir}!',
              die: 'You don\'t make it to the overhang.' }
        ],
        // Noise with no direction, to make it all a bit too much.
        noise: [
            'Your phone buzzes in your pocket. 37 unread messages. You don\'t have time to look.',
            'Somewhere far off, a dog barks three times, then stops.',
            'The wind changes direction, and brings a smell of smoke.',
            'A drop of something cold lands on the back of your neck.',
            'Your heart is beating very fast.',
            'You could swear the trees were closer together a moment ago.',
            'An owl hoots, although it is the middle of the morning.',
            'Your computer\'s voice is still in your head: Go north!',
            'A twig snaps behind you. When you turn, there is nothing there.',
            'You realise you are holding your breath.'
        ],
        // Things lying around. Some you must not touch.
        things: [
            { deadly: true, n: ['mushroom', 'mushrooms'], here: 'A ring of pale mushrooms glows faintly.', x: 'They are pale blue and glow faintly. They smell like almonds.',
              touch: 'You pick a mushroom. Your fingers go numb, then your arm, then the rest of you.' },
            { deadly: true, n: ['berries', 'berry', 'bush'], here: 'A bush is heavy with shiny black berries.', x: 'Black, shiny, perfect berries. A little too perfect.',
              touch: 'You eat a berry. It is the sweetest thing you have ever tasted, and the last.' },
            { deadly: true, n: ['wire', 'tripwire', 'string'], here: 'A thin wire glints at ankle height, between two trunks.', x: 'A wire, pulled tight. It disappears into the leaves at both ends.',
              touch: 'You touch the wire. Somewhere in the leaves, something clicks.' },
            { deadly: true, n: ['frog', 'frogs'], here: 'A tiny frog, bright yellow and blue, sits on a leaf.', x: 'It is beautiful. Things that look like that usually want you to know something.',
              touch: 'You pick up the frog. Your hands start to burn, then you can\'t feel them at all.' },
            { n: ['backpack', 'bag', 'pack'], here: 'A backpack hangs from a branch.', x: 'An old canvas backpack. It\'s empty, apart from a compass that only points at you.',
              touch: 'You take the compass out of the backpack. Its needle swings to point at you, and stays there. You put it back.' },
            { n: ['stone', 'stones', 'cairn'], here: 'Someone has piled stones into a neat little tower.', x: 'Seven flat stones, each smaller than the one below.',
              touch: 'You add a stone to the top. It wobbles, and stays. For some reason, you feel better.' },
            { n: ['feather'], here: 'A long grey feather is stuck in the mud.', x: 'An ordinary feather, as far as you can tell.',
              touch: 'You pick up the feather, then feel silly, and put it back.' },
            { n: ['map', 'paper'], here: 'A soggy paper map is lying in a puddle.', x: 'The map is of a different forest entirely. Someone has circled a spot and written: NOT HERE.',
              touch: 'The map falls apart in your hands.' }
        ]
    };

    // Stage 5: what `cat breaktime.c` shows on OTTO's terminal.
    var tdSrc = [
        '/* BREAKTIME DEFENSE v1.0',
        ' * (c) 2000. Written in one night. */',
        '#include "breaktime.h"',
        '',
        'int build(int x, int y, int type)',
        '{',
        '    if (gold < cost[type])',
        '        return NO_GOLD;',
        '    if (map[y][x] == TREE || tower[y][x])',
        '        return TAKEN;',
        '    /* TODO: check that (x, y) is grass */',
        '    tower[y][x] = type;',
        '    gold -= cost[type];',
        '    return OK;',
        '}',
        '',
        'void crawl(struct slime *s)',
        '{',
        '    if (tower[s->next.y][s->next.x])',
        '        return;    /* wait */',
        '    s->pos = s->next;',
        '}'
    ].join('\n');

    window.CMS_WORLD = {
        intro: intro, src: src, tdSrc: tdSrc, forest: forest, finale: finale,
        city: city, cityNoRoad: cityNoRoad, cityDiagonal: cityDiagonal, north: north, door: door, cityHints: cityHints,
        marketStart: marketStart, shops: shops, streets: streets, marketEdge: marketEdge, marketLook: marketLook,
        groups: groups, passersby: passersby, partners: partners
    };
})();
