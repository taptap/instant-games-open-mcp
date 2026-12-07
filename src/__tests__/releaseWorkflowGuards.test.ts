import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';

function readWorkflow(name: string) {
  return readFileSync(join(process.cwd(), '.github', 'workflows', name), 'utf8');
}

function getStepBody(workflow: string, stepName: string) {
  const step = workflow.slice(workflow.indexOf(`- name: ${stepName}`));
  const nextStepIndex = step.indexOf('\n      - name:', 1);

  return nextStepIndex === -1 ? step : step.slice(0, nextStepIndex);
}

function getMatrixTargetBody(workflow: string, target: string) {
  const targetMarker = `target: ${target}`;
  const targetIndex = workflow.indexOf(targetMarker);
  const targetBody = workflow.slice(targetIndex);
  const nextTargetIndex = targetBody.indexOf('\n          - host:', targetMarker.length);

  return nextTargetIndex === -1 ? targetBody : targetBody.slice(0, nextTargetIndex);
}

describe('release PR required workflow guards', () => {
  it('requires proxy checks on the selected release source before npm publish', () => {
    const workflow = readWorkflow('release.yml');
    const step = getStepBody(workflow, 'Verify standalone proxy release');
    expect(step).toContain('git diff --exit-code "${{ github.sha }}" HEAD --');
    expect(step).toContain('src/ legacy/ scripts/ bin/ config/ native/');
    expect(step).toContain('npm test -- --runInBand');
    for (const suite of [
      'mcpProxyCompatibility',
      'mcpProxyLifecycle',
      'mcpProxyTag',
      'mcpProxyCookieFetch',
    ]) {
      expect(step).toContain(`src/__tests__/${suite}.test.ts`);
    }
    expect(step).toContain('node scripts/bundle-proxy.js');
    expect(step).not.toContain('continue-on-error');
    expect(workflow.indexOf('- name: Verify standalone proxy release')).toBeGreaterThan(
      workflow.indexOf('- name: Set release package version')
    );
    expect(workflow.indexOf('- name: Verify standalone proxy release')).toBeLessThan(
      workflow.indexOf('- name: Verify or publish npm package')
    );
  });

  it('checks the published proxy before promoting an existing npm version', () => {
    const step = getStepBody(readWorkflow('release.yml'), 'Verify or publish npm package');
    expect(step).toContain('set -euo pipefail');
    expect(step).toContain('npm pack "@taptap/instant-games-open-mcp@${VERSION}"');
    expect(step).toContain('cmp dist/proxy.js "$EXISTING_DIR/package/dist/proxy.js"');
    expect(step).toContain('cmp bin/taptap-mcp-proxy "$EXISTING_DIR/package/bin/taptap-mcp-proxy"');
    expect(step.indexOf('cmp dist/proxy.js')).toBeLessThan(step.indexOf('npm dist-tag add'));
  });

  (process.platform === 'win32' ? it.skip : it).each(['matching', 'old-bundle', 'old-launcher'])(
    'executes the existing npm artifact guard without registry writes: %s',
    (scenario) => {
      const directory = mkdtempSync(join(tmpdir(), 'proxy-release-guard-'));
      try {
        for (const prefix of ['', 'fixture/package/']) {
          mkdirSync(join(directory, prefix, 'dist'), { recursive: true });
          mkdirSync(join(directory, prefix, 'bin'), { recursive: true });
          writeFileSync(join(directory, prefix, 'dist/proxy.js'), 'fixed proxy');
          writeFileSync(join(directory, prefix, 'bin/taptap-mcp-proxy'), 'fixed launcher');
        }
        if (scenario !== 'matching') {
          const file = scenario === 'old-bundle' ? 'dist/proxy.js' : 'bin/taptap-mcp-proxy';
          writeFileSync(join(directory, 'fixture/package', file), 'old content');
        }
        const archive = join(directory, 'fixture.tgz');
        execFileSync('tar', ['-czf', archive, '-C', join(directory, 'fixture'), 'package']);
        const workflow = parse(readWorkflow('release.yml'));
        const run = workflow.jobs.release.steps
          .find((step: { name?: string }) => step.name === 'Verify or publish npm package')
          .run.replace('${{ steps.release_version.outputs.version }}', '1.0.0');
        const result = spawnSync(
          'bash',
          [
            '-c',
            `
            npm() {
              case "$1" in
                view) return 0 ;;
                pack) cp "$FIXTURE_ARCHIVE" "\${@: -1}/fixture.tgz" ;;
                dist-tag) echo PROMOTED ;;
                *) echo UNEXPECTED_NPM_COMMAND; return 1 ;;
              esac
            }
            ${run}
            `,
          ],
          {
            cwd: directory,
            encoding: 'utf8',
            env: { ...process.env, FIXTURE_ARCHIVE: archive },
            timeout: 10000,
          }
        );
        expect(result.error).toBeUndefined();
        expect(result.stdout).not.toContain('UNEXPECTED_NPM_COMMAND');
        if (scenario === 'matching') {
          expect(result.status).toBe(0);
          expect(result.stdout).toContain('PROMOTED');
        } else {
          expect(result.status).not.toBe(0);
          expect(result.stdout).not.toContain('PROMOTED');
        }
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    }
  );

  it('runs CodeQL for release PRs targeting main', () => {
    const workflow = readWorkflow('codeql.yml');

    expect(workflow).toContain('pull_request:');
    expect(workflow).toContain('branches: [main]');
    expect(workflow).not.toContain("startsWith(github.head_ref || '', 'release/')");
  });

  it('provides a deterministic review guard for generated release PRs', () => {
    const workflow = readWorkflow('release-review-guard.yml');

    expect(workflow).toContain('name: Release PR Review Guard');
    expect(workflow).toContain('name: review');
    expect(workflow).toContain("if: startsWith(github.head_ref || '', 'release/')");
    expect(workflow).not.toContain("startsWith(github.event.pull_request.title, 'ci(release):')");
    expect(workflow).toContain('Validate generated release PR');
    expect(workflow).toContain('git diff --name-only "$BASE_SHA...$HEAD_SHA"');
    expect(workflow).toContain('Unexpected file in release PR');
    expect(workflow).toContain('package.json version');
  });

  it('does not add skip-ci directives to generated release PRs', () => {
    const workflow = readWorkflow('release.yml');

    expect(workflow).not.toContain('[skip ci]');
    expect(workflow).not.toContain('[ci skip]');
    expect(workflow).not.toContain('[skip actions]');
  });

  it('reuses native binaries only from the current main package release', () => {
    const workflow = readWorkflow('release.yml');
    const nativeCheckStep = getStepBody(workflow, 'Check native changes');
    const releaseCheckStep = getStepBody(workflow, 'Check existing release assets');
    const downloadStep = getStepBody(
      workflow,
      'Download native binaries from main package release'
    );

    expect(nativeCheckStep).toContain(
      'MAIN_RELEASE_TAG="v${{ steps.version.outputs.current_version }}"'
    );
    expect(nativeCheckStep).not.toContain('git describe --tags');

    expect(releaseCheckStep).toContain(
      'MAIN_RELEASE_TAG="v${{ steps.version.outputs.current_version }}"'
    );
    expect(releaseCheckStep).not.toContain('gh release list');
    for (const asset of [
      'taptap-signer.darwin-x64.node',
      'taptap-signer.darwin-arm64.node',
      'taptap-signer.linux-x64-gnu.node',
      'taptap-signer.linux-x64-musl.node',
      'taptap-signer.linux-arm64-musl.node',
      'taptap-signer.win32-x64-msvc.node',
    ]) {
      expect(releaseCheckStep).toContain(asset);
    }

    expect(downloadStep).toContain(
      'MAIN_RELEASE_TAG="v${{ needs.analyze.outputs.current_version }}"'
    );
    expect(downloadStep).not.toContain('gh release list');
  });

  it('builds native targets with reproducible cross-compilation guards', () => {
    for (const workflowName of ['release.yml', 'build-native.yml']) {
      const workflow = readWorkflow(workflowName);
      const macX64Target = getMatrixTargetBody(workflow, 'x86_64-apple-darwin');
      const linuxArm64MuslTarget = getMatrixTargetBody(workflow, 'aarch64-unknown-linux-musl');

      expect(macX64Target).toContain('npm run build -- --target x86_64-apple-darwin');

      expect(linuxArm64MuslTarget).toContain('set -euo pipefail');
      expect(linuxArm64MuslTarget).toContain(
        'rustup toolchain install 1.97.0 --profile minimal --target aarch64-unknown-linux-musl'
      );
      expect(linuxArm64MuslTarget).toContain('export RUSTUP_TOOLCHAIN=1.97.0');
      expect(linuxArm64MuslTarget).toContain('rustc --version');
      expect(linuxArm64MuslTarget).toContain('zig version');
      expect(linuxArm64MuslTarget).not.toContain('rustup update stable');
    }
  });

  it('creates generated release PRs with the release GitHub App token', () => {
    const workflow = readWorkflow('release.yml');

    expect(workflow).toContain('uses: actions/create-github-app-token@v2');
    expect(workflow).toContain('app-id: ${{ secrets.RELEASE_APP_ID }}');
    expect(workflow).toContain('private-key: ${{ secrets.RELEASE_APP_PRIVATE_KEY }}');
    expect(workflow).toContain('token: ${{ steps.app-token.outputs.token }}');
    expect(workflow).toContain('Generate release write app token');
    expect(workflow).toContain('id: write-app-token');

    for (const stepName of ['Create Pull Request', 'Auto-merge PR']) {
      const stepBody = getStepBody(workflow, stepName);

      expect(stepBody).toContain('GH_TOKEN: ${{ steps.write-app-token.outputs.token }}');
      expect(stepBody).not.toContain('GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}');
    }

    const releaseStep = getStepBody(workflow, 'Create GitHub Release');
    expect(releaseStep).toContain('GH_TOKEN: ${{ steps.final-app-token.outputs.token }}');
    expect(releaseStep).not.toContain('GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}');
  });

  it('can recover a timed-out generated release PR without duplicating state', () => {
    const workflow = readWorkflow('release.yml');

    expect(workflow).toContain('Resolve existing release PR');
    expect(workflow).toContain('gh pr list');
    expect(workflow).toContain('--head "$BRANCH"');
    expect(workflow).toContain('state=${PR_STATE}');
    expect(workflow).toContain("if: success() && steps.release_pr.outputs.state != 'MERGED'");
    expect(workflow).toContain("if: success() && steps.release_pr.outputs.url == ''");
    expect(workflow).toContain('if git ls-remote --exit-code --heads origin "$BRANCH"');
    expect(workflow).toContain('Release branch package.json already has version ${VERSION}');
    expect(workflow).toContain('Existing release PR was closed without merging');

    const resolveStep = getStepBody(workflow, 'Resolve existing release PR');
    expect(resolveStep.match(/gh pr list/g)).toHaveLength(1);
    expect(resolveStep.match(/echo "branch=\$\{BRANCH\}"/g)).toHaveLength(1);

    const branchStep = getStepBody(workflow, 'Create release branch');
    expect(branchStep).not.toContain('id: branch');
    expect(branchStep).not.toContain('echo "branch=$BRANCH"');
  });

  it('keeps npm, tag, and GitHub Release creation idempotent for retries', () => {
    const workflow = readWorkflow('release.yml');

    expect(workflow).toContain('Verify or publish npm package');
    expect(workflow).toContain('npm view "@taptap/instant-games-open-mcp@${VERSION}" version');
    expect(workflow).toContain('already exists on npm');
    expect(workflow).toContain('git ls-remote --exit-code --tags origin "v${VERSION}"');
    expect(workflow).toContain('Existing tag v${VERSION} points to');
    expect(workflow).toContain('GitHub Release v${VERSION} already exists');

    const releaseStep = getStepBody(workflow, 'Create GitHub Release');
    expect(releaseStep).toMatch(
      /git config user\.name "github-actions\[bot\]"[\s\S]*git tag -a "v\$\{VERSION\}"/
    );
    expect(releaseStep).toContain(
      'RELEASE_COMMIT=${{ steps.wait_for_merge.outputs.release_commit }}'
    );
    expect(releaseStep).toContain(
      'git tag -a "v${VERSION}" "$RELEASE_COMMIT" -m "Release v${VERSION}"'
    );
    expect(releaseStep).toContain('git diff --quiet "$WORKFLOW_COMMIT" "$SOURCE_COMMIT" --');
    expect(releaseStep).not.toContain('git checkout -B main');
  });

  it('tags the source commit whose native tree produced the release assets', () => {
    const workflow = readWorkflow('release.yml');
    const notesStep = getStepBody(workflow, 'Generate filtered main package release notes');
    const waitStep = getStepBody(workflow, 'Wait for release PR merge');
    const releaseStep = getStepBody(workflow, 'Create GitHub Release');

    expect(notesStep).toContain('LAST_RELEASE_TAG: v${{ needs.analyze.outputs.current_version }}');
    expect(waitStep).toContain('--json mergeCommit,headRefOid');
    expect(waitStep).toContain('INITIAL_PR_STATE="${{ steps.release_pr.outputs.state }}"');
    expect(waitStep).toContain('RELEASE_COMMIT="$PR_HEAD_COMMIT"');
    expect(waitStep).toContain('RELEASE_COMMIT="$MERGE_COMMIT"');
    expect(waitStep).toContain('release_commit=${RELEASE_COMMIT}');
    expect(waitStep).toContain('pr_head_commit=${PR_HEAD_COMMIT}');
    expect(waitStep).toContain('pr_number=${PR_NUMBER}');

    expect(releaseStep).toContain('PR_NUMBER=${{ steps.wait_for_merge.outputs.pr_number }}');
    expect(releaseStep).toContain('git fetch origin "refs/pull/${PR_NUMBER}/head"');
    expect(releaseStep).toContain('SOURCE_COMMIT="$RELEASE_COMMIT"');
    expect(releaseStep).toContain('SOURCE_COMMIT="$TAG_TARGET"');
    expect(releaseStep).toContain(
      '[ "$TAG_TARGET" != "$PR_HEAD_COMMIT" ] && [ "$TAG_TARGET" != "$MERGE_COMMIT" ]'
    );
    expect(releaseStep).toContain('git diff --name-only "$WORKFLOW_COMMIT" "$SOURCE_COMMIT" --');
    expect(releaseStep).toContain('Native source changed after workflow dispatch');
    expect(releaseStep).toContain('points to unexpected commit ${TAG_TARGET}');
  });

  it('creates a reviewable Maker version policy PR after Maker package publish', () => {
    const workflow = readWorkflow('publish-maker.yml');
    const parsed = parse(workflow);
    const dispatchInputs = parsed.on.workflow_dispatch.inputs as Record<
      string,
      { type: string; options?: string[] }
    >;

    expect(Object.keys(dispatchInputs)).toEqual(['tag']);
    expect(dispatchInputs.tag.type).toBe('choice');
    expect(dispatchInputs.tag.options).toEqual(['beta', 'latest']);
    expect(workflow).toContain('contents: write');
    expect(workflow).toContain('pull-requests: write');
    expect(workflow).toContain('group: publish-maker-package');
    expect(workflow).toContain('node scripts/resolve-maker-source-ref.js');
    expect(workflow).toContain('ref: ${{ needs.resolve-version.outputs.target_sha }}');
    expect(workflow).toContain('npm run maker:canvas:check');
    expect(workflow).toContain('cache: npm');
    expect(workflow).toContain('if [ "$ON_MAIN" = "true" ]; then');
    expect(workflow).toContain('git push origin "${TARGET_SHA}:refs/tags/${tag_name}"');
    expect(workflow).toContain('gh release create "$tag_name"');
    expect(workflow).toContain('path: .policy-pr-workspace');
    expect(workflow).toContain('node scripts/update-maker-version-policy.cjs');
    expect(workflow).toContain('--file .policy-pr-workspace/config/maker-version-policy.json');
    expect(workflow).toContain('--tag "$NPM_TAG"');
    expect(workflow).toContain('--version "$MAKER_PACKAGE_VERSION"');
    expect(workflow).toContain('uses: actions/create-github-app-token@v2');
    expect(workflow).toContain('id: version-policy-token');
    expect(workflow).toContain('uses: peter-evans/create-pull-request@v6');
    expect(workflow).toContain('token: ${{ steps.version-policy-token.outputs.token }}');
    expect(workflow).toContain('base: main');
    expect(workflow).toContain(
      'chore/update-maker-version-policy-${{ needs.resolve-version.outputs.version }}'
    );
    expect(workflow).toContain('Preserve minimum_supported, blacklist, and message policy fields');
    expect(workflow).toContain('gh pr merge "$PR_NUMBER" --auto --squash');
  });

  it('refreshes the release app token after waiting for PR merge', () => {
    const workflow = readWorkflow('release.yml');

    expect(workflow).toContain('Wait for release PR merge');
    expect(workflow).toContain('Generate final release app token');
    expect(workflow).toContain('id: final-app-token');

    const waitStep = getStepBody(workflow, 'Wait for release PR merge');
    expect(waitStep).toContain('GH_TOKEN: ${{ github.token }}');
    expect(waitStep).toContain('for i in $(seq 1 360)');
    expect(waitStep).toContain('state=${STATE}');
    expect(waitStep).toContain('merge_commit=${MERGE_COMMIT}');

    const releaseStep = getStepBody(workflow, 'Create GitHub Release');
    expect(releaseStep).toContain(
      "if: success() && steps.wait_for_merge.outputs.state == 'MERGED'"
    );
    expect(releaseStep).toContain('GH_TOKEN: ${{ steps.final-app-token.outputs.token }}');
    expect(releaseStep).toContain('echo "::add-mask::${GIT_AUTH_HEADER}"');
    expect(releaseStep).toContain('AUTHORIZATION: basic ${GIT_AUTH_HEADER}');
    expect(releaseStep).not.toContain('for i in $(seq 1 360)');
  });

  it('refreshes the release write app token after build steps before PR operations', () => {
    const workflow = readWorkflow('release.yml');

    const writeTokenStep = getStepBody(workflow, 'Generate release write app token');
    expect(writeTokenStep).toContain('id: write-app-token');
    expect(workflow.indexOf('Generate release write app token')).toBeGreaterThan(
      workflow.indexOf('Run tests')
    );
    expect(workflow.indexOf('Generate release write app token')).toBeLessThan(
      workflow.indexOf('Resolve existing release PR')
    );

    const configureStep = getStepBody(workflow, 'Configure release write app token');
    expect(configureStep).toContain('GH_TOKEN: ${{ steps.write-app-token.outputs.token }}');
    expect(configureStep).toContain('x-access-token:%s');
    expect(configureStep).toContain('echo "::add-mask::${GIT_AUTH_HEADER}"');
    expect(configureStep).toContain('AUTHORIZATION: basic ${GIT_AUTH_HEADER}');
    expect(configureStep).not.toContain('AUTHORIZATION: bearer');

    for (const stepName of [
      'Resolve existing release PR',
      'Create Pull Request',
      'Auto-merge PR',
    ]) {
      const stepBody = getStepBody(workflow, stepName);

      expect(stepBody).toContain('GH_TOKEN: ${{ steps.write-app-token.outputs.token }}');
    }
  });

  it('stops release writes after detecting a closed release PR', () => {
    const workflow = readWorkflow('release.yml');

    for (const stepName of [
      'Create release branch',
      'Set release package version',
      'Commit and push release branch',
      'Auto-merge PR',
    ]) {
      const stepBody = getStepBody(workflow, stepName);

      expect(stepBody).toContain("if: success() && steps.release_pr.outputs.state != 'MERGED'");
    }

    const createPrStep = getStepBody(workflow, 'Create Pull Request');
    expect(createPrStep).toContain("if: success() && steps.release_pr.outputs.url == ''");
  });

  it('does not fail when auto-merge is already enabled on a reused release PR', () => {
    const workflow = readWorkflow('release.yml');

    const autoMergeStep = getStepBody(workflow, 'Auto-merge PR');
    expect(autoMergeStep).toContain('autoMergeRequest');
    expect(autoMergeStep).toContain('Auto-merge is already enabled for PR #$PR_NUMBER');
    expect(autoMergeStep).toContain('exit 0');
    expect(autoMergeStep).toMatch(
      /AUTO_MERGE_ENABLED=\$\(gh pr view "\$PR_NUMBER"[\s\S]*gh pr merge "\$PR_NUMBER"/
    );
  });
});
