/** Consignes de composition pour Lyria : genre, humeur, instruments, tempo, structure. Une même famille sonore partout. */
export interface TrackDef { id: string; label: string; seconds: number; loop: boolean; prompt: string }

const SOUND = 'Hobby-workshop jazz: brushed drum kit, warm upright double bass, glockenspiel and vibraphone, and percussion made of tapped plastic model parts, clicking sprue cutters, sanding strokes and rattling paint jars. Dry, intimate close-miked recording, vintage tape warmth, clean mix.';
const MOTIF = 'A short five-note rising glockenspiel motif is the signature of the whole soundtrack: state it clearly, then vary it.';
const LOOP = 'Made to loop in a video game: full groove from the very first bar with no intro, steady intensity, room left for sound effects, no solo climax, no fade-out, and a last bar that leads straight back into the first.';
const INSTRUMENTAL = 'Purely instrumental: no vocals, no humming, no speech.';

const loop = (id: string, label: string, seconds: number, mood: string): TrackDef => ({
  id, label, seconds, loop: true, prompt: [`Create a ${seconds}-second instrumental track. ${mood}`, SOUND, MOTIF, LOOP, INSTRUMENTAL].join('\n'),
});
const sting = (id: string, label: string, seconds: number, mood: string): TrackDef => ({
  id, label, seconds, loop: false, prompt: [`Create a ${seconds}-second instrumental piece that plays once. ${mood}`, SOUND, MOTIF, INSTRUMENTAL].join('\n'),
});

export const TRACKS: TrackDef[] = [
  loop('menu', 'Menu', 120, 'Late evening at the workbench: inviting, unhurried, a little mysterious. 84 BPM, D minor with warm major turns. Vibraphone chords, walking bass, soft brushes.'),
  loop('map-1', 'Carte, acte I', 110, 'Planning the route on a sheet of paper: curious, light-footed, optimistic. 96 BPM, F major. Plucked bass, finger snaps on plastic, a sparse glockenspiel.'),
  loop('map-2', 'Carte, acte II', 110, 'Tiptoeing through an attic at night: hesitant, dusty, playful suspense. 88 BPM, G minor. Bowed bass notes, muted vibraphone, creaking wood used as percussion.'),
  loop('map-3', 'Carte, acte III', 110, 'Crossing an elegant shop window at night: chic, tense, glittering. 92 BPM, B flat minor. Ride cymbal, cool vibraphone, a restrained muted trumpet far away.'),
  loop('combat-1', 'Combat, acte I', 130, 'A cheeky toy-sized tank skirmish: bouncy, sly, propulsive. 126 BPM, D minor. Driving double bass riff, tight brushes switching to sticks, snapping plastic on the off-beats, short bass clarinet stabs.'),
  loop('combat-2', 'Combat, acte II', 130, 'A cat-and-mouse fight in the dark: sneaky, syncopated, restless. 132 BPM, G minor. Ostinato bass, toms played with mallets, scraping files, nervous vibraphone figures.'),
  loop('combat-3', 'Combat, acte III', 130, 'A duel under the spotlights: brash, stylish, high stakes. 138 BPM, B flat minor. Hard-swinging drums, growling baritone saxophone, brassy stabs, hammered metal parts.'),
  loop('elite', 'Élite', 120, 'A heavy, over-engineered opponent rolls in: menacing, stubborn, swaggering. 112 BPM, C minor. Slow heavy swing, low bass and baritone saxophone in unison, ratchet and wrench hits on the back-beat.'),
  loop('boss-1', 'Boss, acte I', 150, 'The master of the workbench: big, theatrical, relentless. 140 BPM, D minor. Big-band energy, pounding toms, bass ostinato, bold low brass, metal ruler twangs.'),
  loop('boss-2', 'Boss, acte II', 150, 'The thing in the attic: looming, uneven, unnerving. 7/8 time at 144 BPM, G minor. Bowed bass growls, prepared piano, heavy wooden knocks, frantic brushes.'),
  loop('boss-3', 'Boss, acte III', 160, 'The final masterpiece of the collection: grand, dazzling, desperate. 152 BPM, B flat minor. Full big band, rolling drums, soaring vibraphone and glockenspiel, hammered brass parts.'),
  loop('shop', 'Marchand', 90, 'Haggling at a tiny market stall: jaunty, cunning, good-humoured. 104 BPM, C major. Slap bass, bright vibraphone, coins and screws shaken in a tin.'),
  loop('rest', 'Repos', 90, 'Paint drying by candlelight: tender, slow, safe. 66 BPM, F major. Soft vibraphone, long bass notes, very light brushes, a paintbrush swirled in a glass of water.'),
  loop('event', 'Événement', 90, 'Something odd on the workbench: whimsical, questioning, slightly eerie. 80 BPM, E minor. Pizzicato bass, celesta-like glockenspiel, unexpected silences, a music box winding up.'),
  sting('victory', 'Victoire', 40, 'The kit is finished and goes on the shelf of honour: proud, joyful, a wink at the end. 120 BPM, D major. The motif returns as a small swinging fanfare and lands on a warm final chord.'),
  sting('defeat', 'Défaite', 30, 'A wheel rolls off the table: wry, tender, not tragic. 60 BPM, D minor. The motif, slower and falling instead of rising, over a lone double bass; one last plastic click, then quiet.'),
];
