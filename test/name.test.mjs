// The ribbon must never fold over itself: angle has to keep rising along it at every moment, both ways.
const root = process.argv[2] || 'site'; const { Ribbon, TOTAL } = await import(`../${root}/name.js`);
const n = new Ribbon(); let bad = 0, longest = 0;
const look = (label) => { for (let i = 0; i < TOTAL * 60 + 40; i++) { n.step(1 / 60); n.shape(0.6, i / 60); if (n.end <= n.start) continue; longest = Math.max(longest, n.end - n.start); for (let j = 1; j < 260; j++) if (n.piece.a[j] < n.piece.a[j - 1] - 1e-6 && n.piece.r[j] > 1.004) { bad++; if (bad < 4) console.log('fold', label, i, j); } } };
n.comeOut(0); look('out'); console.log('after coming out:', n.flow); n.goIn(1); look('in'); console.log('after going in:', n.flow, 'letters inside', n.inside, '| folds', bad, '| longest', (longest / 6.283).toFixed(2), 'turns');
process.exit(bad ? 1 : 0);
