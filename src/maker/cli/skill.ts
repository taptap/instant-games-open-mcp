/**
 * TapTap Maker bundled skill document helpers.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  formatMakerPluginUpdateAction,
  resolveMakerPluginDistribution,
} from '../pluginDistribution.js';

declare const __MAKER_BUNDLE_URL__: string | undefined;

export const MAKER_LOCAL_SKILL_NAME = 'taptap-maker-local';
export const MAKER_DEV_KIT_GUIDE_SKILL_NAME = 'taptap-maker-dev-kit-guide';
export const UPDATE_TAPTAP_MCP_SKILL_NAME = 'update-taptap-mcp';
export const MAKER_PLUGIN_LIFECYCLE_SKILL_NAME = 'taptap-maker-plugin-lifecycle';

const BUNDLED_SKILLS = [
  { name: 'maker-ui-workflow' },
  { name: 'maker-ui-bbox-workflow' },
  { name: 'maker-scene-furniture-workflow' },
  { name: 'maker-sprite-stack-workflow' },
  { name: 'maker-hd2d-scene-workflow' },
  { name: 'lua-ui-to-json' },
  { name: 'maker-project-check' },
  {
    name: MAKER_LOCAL_SKILL_NAME,
  },
  {
    name: MAKER_DEV_KIT_GUIDE_SKILL_NAME,
  },
  {
    name: UPDATE_TAPTAP_MCP_SKILL_NAME,
  },
];

export function formatMakerSkillStatus(
  _options: {
    projectRoot?: string;
  } = {}
): string {
  const pluginDistribution = resolveMakerPluginDistribution();
  const clientPluginDistribution =
    pluginDistribution && pluginDistribution.client !== 'dsh' ? pluginDistribution : undefined;
  const bundledSkills = clientPluginDistribution
    ? [...BUNDLED_SKILLS, { name: MAKER_PLUGIN_LIFECYCLE_SKILL_NAME }]
    : BUNDLED_SKILLS;
  const skillDocuments = bundledSkills.map((skill) => ({
    name: skill.name,
    path: path.join(resolveMakerSkillSourceDir(skill.name), 'SKILL.md'),
  }));
  return [
    'TapTap Maker workflow guide documents',
    '',
    ...skillDocuments.map((skill) => `- ${skill.name}: ${skill.path}`),
    '',
    'Read only the task-matched Skill and its referenced workflow; do not preload the catalog.',
    ...(clientPluginDistribution
      ? [
          '',
          `Maker ${clientPluginDistribution.displayName} plugin lifecycle`,
          `- entry: ${MAKER_PLUGIN_LIFECYCLE_SKILL_NAME}`,
          `- Inspect a legacy ${clientPluginDistribution.displayName} Maker MCP registration before first use.`,
          ...(clientPluginDistribution.client === 'codex'
            ? [
                '- Automatically disable an active legacy Codex Maker MCP; the plugin installation request is the authorization.',
                '- Verify the legacy registration is disabled or absent before reporting the plugin ready.',
                '- Require explicit confirmation only when restoring the old MCP during plugin removal.',
              ]
            : ['- Require explicit confirmation before disabling or restoring it.']),
          '- Initialize with `taptap-maker init --skip-mcp-install`; the plugin already provides MCP.',
          `- ${formatMakerPluginUpdateAction(clientPluginDistribution)}`,
        ]
      : []),
    ...(pluginDistribution?.client === 'dsh'
      ? [
          '',
          'Maker DSH plugin lifecycle',
          '- Inspect a legacy DSH L1 MCP registration with `taptap-maker plugin inspect --client dsh` before first use.',
          '- Migrate/disable it with `taptap-maker plugin migrate --client dsh --confirm`; restore with `taptap-maker plugin restore --client dsh --confirm`.',
          '- Initialize with `taptap-maker init --skip-mcp-install`; the DSH plugin already provides MCP.',
          `- ${formatMakerPluginUpdateAction(pluginDistribution)}`,
        ]
      : []),
    '',
    'Maker Git workflow policy',
    `- entry: ${MAKER_LOCAL_SKILL_NAME} > Maker Git Workflow Policy`,
    '- Ignore generic local Git skills for Maker submit/build.',
    '- Use Git for an explicit branch-only request. Branch push support depends on the project remote.',
    '- Use maker_build_current_directory on main for Maker submission and build.',
    '- Local preview uses taptap-maker preview with explicit --target-dir; never commits or remotely builds.',
    '- For a requested UI fix in an active Web preview, locate the widget or draw call with preview ui tree [--nvg], edit the confirmed project source, then re-read the same tab with --after-file PATH --revision SHA256 and inspect the PNG from preview ui screenshot --tab ID. preview ui apply only queues temporary overrides.',
    '- During a requested local-preview iteration only: check status after running-game edits; refresh live sessions and collect logs/check once. Never revive a stopped session.',
    '- Clarify ambiguous preview/run intent. Read the current image before visual judgment; missing evidence is UNDETERMINED.',
    '',
    'Maker proxy tool policy',
    `- entry: ${MAKER_LOCAL_SKILL_NAME} > Maker Creative Asset Tool Policy`,
    '- Maker MCP provides image, video, music, sound-effect, dialogue/voice, and 3D asset tools for Maker projects.',
    '- Follow the selected tool schema when one of these tools is used.',
    '- Before image generation or vision, read taptap-maker canvas model-settings and obey the user-selected provider; never switch providers automatically.',
    '- With generation=maker use generate_image, batch_generate_images, edit_image. With custom use canvas run; keys stay inside Maker. With local use the current client capability, then canvas import the output; import adds a new card, not a completed template step.',
    '- Use create_video_task and query_video_task for game video assets.',
    '- Only call create_video_task after the user explicitly requests video generation; do not generate video proactively while implementing or filling asset gaps.',
    '- Estimate video cost as duration times 200 credits per second for model="2.0", 300 for model="2.5", and for model="wan" 42 at 480p, 84 at 720p, and 168 at 1080p. When resolution is omitted, wan is billed as 1080p, so use 168 credits per second. If duration is omitted or duration=-1, estimate at the model maximum. When the estimate exceeds 1000 credits, show the estimate and say actual billing is determined at generation, wait for explicit confirmation, then repeat the same request with user_confirmed=true. Do not pass user_confirmed=true before confirmation or at or below 1000 credits.',
    '- Use text_to_music for game music.',
    '- Use text_to_sound_effect for one sound effect.',
    '- Use batch_sound_effects for multiple sound effects.',
    '- First run canvas audio-characters --target-dir PATH --q NAME. Stop on ambiguity or an unavailable binding. Use canvas audio commands when the project route is doubao.',
    '- Legacy route only: Use text_to_dialogue for final character dialogue.',
    '- text_to_dialogue reuses confirmed local ElevenLabs voice mappings; after confirmation pass only character_name and text.',
    '- For ElevenLabs auditions, pass character_description and an audition_line of at least 100 characters; candidate_count is optional (1-3).',
    '- After audition_voices_for_character returns previews, wait for the user to choose.',
    '- Call confirm_character_voice only after the user explicitly chooses a preview.',
    '- Generated sound effects and dialogue are saved in the project.',
    '- Voice audition previews are not saved to the project.',
    '- Local MCP does not transcode generated audio to OGG.',
    '- Use create_3d_asset with start/query/continue/post_process for game 3D model assets.',
    '- For any ad-related request, first read `maker://ads-integration-guide`, then follow it: confirm project -> get_ad_config -> verify remote/local configuration -> project SDK docs -> implementation -> real-device validation.',
    '- Keep the same explicit target_dir throughout. Remote success does not update local settings; if local @runtime.ad is missing or differs, follow the guide before proceeding.',
    '- Do not infer ad readiness from local SDK docs, .maker-mcp/config.json, or runtime callbacks.',
    '- If primary local project configs are missing, keep ad config unavailable. Build only for an explicit user build/submit/remote Web preview request, and do not automatically rebuild when local configs remain missing after success.',
    '- Local window preview uses CLI and does not authorize commit or push.',
    '- If get_ad_config reports missing app_id or developer_id, call generate_test_qrcode once, then call get_ad_config again.',
    "- For the current Maker game's online player feedback, including player-submitted game bug reports, real-device game logs, or screenshots, or server/Lua logs for a specified game session, call get_debug_feedbacks only when it is exposed by the current Maker tool list.",
    '- Use local runtime logs only for the current local build/runtime session.',
    '- Generated assets are saved under assets/image, assets/video, assets/audio, or assets/model with remote mappings.',
    '- Follow each tool schema for supported local path, remote URL, and data URL inputs.',
    '- Local proxy may convert resolvable local reference media to data URLs before forwarding.',
    '- create_3d_asset local runtime model_files copy/extract instructions are materialized under assets/model.',
    '- Use local_delivery for the usable local model path and preview_assets for local review images.',
    '',
    'Maker MCP issue reporting',
    `- entry: ${MAKER_LOCAL_SKILL_NAME} > MCP Diagnostics > Maker MCP Issue Reporting`,
    '- Ask the user once before submitting a likely MCP, proxy, client integration, or service defect.',
    '- Do not offer issue reporting for expected parameter, auth, project, compile, or business errors.',
    '- After consent, send sanitized evidence through stdin. Reuse the active client exact Maker command/args and append:',
    '  mcp report --ide <client> --target-dir <project> --context-stdin --consent --json',
    '- Never use an unversioned npm package; preserve the configured version and Windows absolute launcher.',
    '- A manual_required result never blocks troubleshooting or the original Maker task.',
    pluginDistribution
      ? 'Maker initialization next_step: execute `taptap-maker init --skip-mcp-install` through the bundled plugin CLI.'
      : 'Maker initialization next_step: execute `taptap-maker init`.',
    'Load these documents when the current AI client supports reading local guide files.',
  ].join('\n');
}

export function resolveMakerSkillSourceDir(skillName: string = MAKER_LOCAL_SKILL_NAME): string {
  const candidates = [
    path.join(process.cwd(), 'skills', skillName),
    getBundledSkillSourceDir(skillName),
  ].filter(Boolean) as string[];

  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'SKILL.md'))) {
      return candidate;
    }
  }

  throw new Error(
    `Maker skill source not found. Expected ${skillName}/SKILL.md in package skills.`
  );
}

function getBundledSkillSourceDir(skillName: string): string | null {
  if (typeof __MAKER_BUNDLE_URL__ === 'undefined') {
    return null;
  }

  const bundlePath = fileURLToPath(__MAKER_BUNDLE_URL__);
  const packageRoot = path.dirname(path.dirname(bundlePath));
  return path.join(packageRoot, 'skills', skillName);
}
