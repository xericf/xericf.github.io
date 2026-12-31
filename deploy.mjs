// Publishes site/ as it is in the last commit. GitHub Pages serves the gh-pages branch at www.ericfu.net.
import { execFileSync } from 'node:child_process';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
if (git('status', '--porcelain', '--', 'site')) { console.error('site/ has changes that are not committed. Commit them first.'); process.exit(1); }
git('fetch', 'origin', 'gh-pages');
const tree = git('rev-parse', 'HEAD:site'), live = git('rev-parse', 'origin/gh-pages');
if (tree === git('rev-parse', `${live}^{tree}`)) { console.log('Already live.'); process.exit(); }
const commit = git('commit-tree', tree, '-p', live, '-m', `Publish ${git('rev-parse', '--short', 'HEAD')}`);
git('push', 'origin', `${commit}:refs/heads/gh-pages`);
console.log(`Published. GitHub takes a minute or two to show it. To go back: git push origin ${live}:refs/heads/gh-pages --force`);
