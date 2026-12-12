// Tags HEAD and publishes a GitHub Release with the notes, at the end of a
// deploy (.claude/skills/deploy step 7). yrb4g.com/studio shows these
// Releases as Ruscello's changelog (yG repo, lib/github.js), so nobody writes
// a changelog by hand.
//
// The version comes from the Conventional Commits since the last v* tag:
// feat -> minor, fix/perf -> patch, a breaking change (`feat!:` or
// "BREAKING CHANGE:") -> major, or minor while we are at 0.x. Only feat, fix
// and perf reach the notes: chore, docs, test, refactor are not news for the
// people reading the changelog. Nothing among them since the last tag = no
// release. The first release takes package.json's version.
//
//   node scripts/release.ts            tag, push the tag, create the release
//   node scripts/release.ts --dry-run  print version and notes, touch nothing
//   node scripts/release.ts --check    the self-check of the logic below

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

type Commit = { subject: string; body: string };
const SECTIONS: [string, string[]][] = [['New', ['feat']], ['Fixes', ['fix']], ['Performance', ['perf']]];
const CC = /^(\w+)(?:\(([^)]*)\))?(!)?:\s+(.+)$/;

export function nextRelease(last: string | null, commits: Commit[], firstVersion: string) {
  const parsed = commits.map((c) => {
    const m = CC.exec(c.subject.trim());
    return m && { type: m[1], scope: m[2] || '', breaking: !!m[3] || /^BREAKING[ -]CHANGE:/m.test(c.body), text: m[4] };
  }).filter((c) => c && SECTIONS.some(([, types]) => types.includes(c.type)));
  if (!parsed.length && last) return null;
  let version = firstVersion;
  if (last) {
    const [maj, min, pat] = last.replace(/^v/, '').split('.').map(Number);
    const breaking = parsed.some((c) => c!.breaking);
    const feat = parsed.some((c) => c!.type === 'feat');
    version = breaking && maj > 0 ? `${maj + 1}.0.0` : breaking || feat ? `${maj}.${min + 1}.0` : `${maj}.${min}.${pat + 1}`;
  }
  const notes = SECTIONS.map(([title, types]) => {
    const lines = parsed.filter((c) => types.includes(c!.type)).map((c) => `- ${c!.breaking ? '**Breaking:** ' : ''}${c!.text}${c!.scope ? ` (${c!.scope})` : ''}`);
    return lines.length ? `### ${title}\n${lines.join('\n')}` : '';
  }).filter(Boolean).join('\n\n') || 'First tagged release.';
  return { version: `v${version}`, notes };
}

function check() {
  const c = (subject: string, body = '') => ({ subject, body });
  assert.equal(nextRelease('v0.1.0', [c('chore: x'), c('docs: y')], '0.1.0'), null);
  assert.equal(nextRelease('v0.1.0', [c('fix(app): a')], '')!.version, 'v0.1.1');
  assert.equal(nextRelease('v0.1.3', [c('fix: a'), c('feat(mixes): b')], '')!.version, 'v0.2.0');
  assert.equal(nextRelease('v0.2.0', [c('feat!: a')], '')!.version, 'v0.3.0');
  assert.equal(nextRelease('v1.2.0', [c('fix: a', 'BREAKING CHANGE: gone')], '')!.version, 'v2.0.0');
  assert.deepEqual(nextRelease(null, [], '0.1.0'), { version: 'v0.1.0', notes: 'First tagged release.' });
  assert.equal(nextRelease('v0.1.0', [c('feat(app): a'), c('Merge pull request #2'), c('fix: b'), c('perf(db): c')], '')!.notes,
    '### New\n- a (app)\n\n### Fixes\n- b\n\n### Performance\n- c (db)');
  console.log('release: ok');
}

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function main(dryRun: boolean) {
  let last: string | null = null;
  try { last = git('describe', '--tags', '--abbrev=0', '--match', 'v*', 'HEAD'); } catch {}
  // %x1f between subject and body, %x1e between commits: bodies have newlines.
  const log = last ? git('log', '--no-merges', '--format=%s%x1f%b%x1e', `${last}..HEAD`) : '';
  const commits = log.split('\x1e').map((s) => s.trim()).filter(Boolean).map((s) => { const [subject, body = ''] = s.split('\x1f'); return { subject, body }; });
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const release = nextRelease(last, commits, pkg.version);
  if (!release) return console.log(`No feat/fix/perf since ${last}: no release.`);
  console.log(`${last ?? '(no tag)'} -> ${release.version}\n\n${release.notes}`);
  if (dryRun) return;
  git('tag', '-a', release.version, '-m', release.version, 'HEAD');
  // Only the tag: it carries its commits with it, and origin's main is not
  // part of the deploy (.claude/kb/deploy.md).
  git('push', 'origin', release.version);
  execFileSync('gh', ['release', 'create', release.version, '--title', `Ruscello ${release.version}`, '--notes-file', '-', '--verify-tag'], { input: release.notes, stdio: ['pipe', 'inherit', 'inherit'] });
}

if (process.argv.includes('--check')) check();
else main(process.argv.includes('--dry-run'));
