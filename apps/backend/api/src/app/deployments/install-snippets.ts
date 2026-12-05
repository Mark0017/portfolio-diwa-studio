import type { AppConfigService } from '../config/app-config.service';

export interface InstallInfo {
  apiUrl: string;
  embedScriptUrl: string;
  orbScriptUrl: string;
  embedSnippet: string;
  orbSnippet: string;
  embedPreviewUrl: string;
  orbPreviewUrl: string;
}

/** Copy-paste installation code for an agent, generated from server configuration. */
export function buildInstallInfo(agentId: string, config: AppConfigService): InstallInfo {
  const embedScriptUrl = `${config.embedAppUrl}/embed-loader.js`;
  const orbScriptUrl = `${config.embedOrbAppUrl}/orb-loader.js`;
  return {
    apiUrl: config.publicApiUrl,
    embedScriptUrl,
    orbScriptUrl,
    embedSnippet: [
      '<!-- AI chat widget -->',
      '<script',
      `  src="${embedScriptUrl}"`,
      `  data-agent-id="${agentId}"`,
      `  data-api-url="${config.publicApiUrl}"`,
      '  defer>',
      '</script>',
    ].join('\n'),
    orbSnippet: [
      '<!-- AI voice assistant (orb) -->',
      '<script',
      `  src="${orbScriptUrl}"`,
      `  data-agent-id="${agentId}"`,
      `  data-api-url="${config.publicApiUrl}"`,
      '  defer>',
      '</script>',
    ].join('\n'),
    embedPreviewUrl: `${config.embedAppUrl}/preview?agentId=${encodeURIComponent(agentId)}`,
    orbPreviewUrl: `${config.embedOrbAppUrl}/preview?agentId=${encodeURIComponent(agentId)}`,
  };
}
