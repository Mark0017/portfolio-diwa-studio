import { NotFoundException } from '@nestjs/common';
import { truncate } from '../common/utils/text';
import { gmail } from './google/gmail';
import { googleCalendar } from './google/google-calendar';
import { googleSheets } from './google/google-sheets';
import { IntegrationError, publicHttpsUrl } from './outbound-http';
import {
  arg,
  expectOk,
  need,
  oneLine,
  record,
  single,
  text,
  type ActionContext,
  type Provider,
  type ProviderField,
  type SingleActionProvider,
} from './provider-kit';
import type { IntegrationSettings } from './settings-cipher';

const VISITOR = {
  name: text("The visitor's name, if they gave it."),
  email: text("The visitor's email address, if they gave it."),
};

/** "Name: Ana" lines for the details a visitor gave, and which agent they talked to. */
function from(args: Record<string, unknown>, { agent }: ActionContext): string {
  const lines = [
    ['Name', arg(args, 'name')],
    ['Email', arg(args, 'email')],
    ['Sent by', agent ? `${agent.name} (AI agent)` : ''],
  ];
  return lines.filter(([, value]) => value).map(([label, value]) => `${label}: ${oneLine(value)}`).join('\n');
}

// ---------------------------------------------------------------- webhooks

async function callWebhook(settings: IntegrationSettings, json: unknown, { http }: ActionContext, name: string): Promise<string> {
  const headers: Record<string, string> = settings['secret'] ? { 'X-Agent-Secret': settings['secret'] } : {};
  const response = expectOk(name, await http.request({ method: 'POST', url: settings['url'], headers, json }));
  return truncate(response.text.trim(), 4000);
}

function webhook(id: string, about: Pick<Provider, 'name' | 'icon' | 'summary' | 'setup'>, urlHint: string): SingleActionProvider {
  return {
    id,
    ...about,
    category: 'Automation',
    fields: [
      { key: 'url', label: 'Webhook URL', hint: urlHint, placeholder: 'https://', destination: true, clean: (v) => publicHttpsUrl(v).toString() },
      {
        key: 'secret',
        label: 'Secret',
        hint: 'Sent with every call in the X-Agent-Secret header, so your side can check that it came from this agent.',
        secret: true,
        optional: true,
      },
    ],
    whenToUse: 'The visitor asks for something our team or system has to handle, such as a booking or a quote.',
    testNote: 'Sends a call marked as a test.',
    action: "Sends the visitor's request to the owner's system and returns its reply.",
    parameters: {
      type: 'object',
      properties: {
        request: text('What the visitor wants, with every detail needed to act on it.'),
        ...VISITOR,
        phone: text("The visitor's phone number, if they gave it."),
      },
      required: ['request'],
    },
    async run(settings, args, context) {
      const request = need(args, 'request', 4000);
      const visitor = { name: arg(args, 'name') || null, email: arg(args, 'email') || null, phone: arg(args, 'phone') || null };
      const { agent, conversationId } = context;
      const reply = await callWebhook(settings, { event: 'agent.action', agent, conversationId, request, visitor, sentAt: new Date().toISOString() }, context, about.name);
      return reply || 'The request was sent.';
    },
    async test(settings, context) {
      await callWebhook(settings, { event: 'agent.test', agent: context.agent, request: 'This is a test.', sentAt: new Date().toISOString() }, context, about.name);
      return 'The test call was accepted.';
    },
  };
}

// ------------------------------------------------------------------- slack

/** Slack reads &, < and > as markup, including <!channel>, which would alert everyone. */
const slackText = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function postToSlack(settings: IntegrationSettings, message: string, { http }: ActionContext): Promise<void> {
  expectOk('Slack', await http.request({ method: 'POST', url: settings['webhookUrl'], json: { text: slackText(message) } }));
}

const slack: SingleActionProvider = {
  id: 'slack',
  name: 'Slack',
  category: 'Productivity',
  icon: 'bi-slack',
  summary: 'Alert your team in a Slack channel.',
  setup: 'In Slack, create an app with Incoming Webhooks turned on, add it to a channel, and copy the webhook URL.',
  fields: [
    {
      key: 'webhookUrl',
      label: 'Webhook URL',
      hint: 'Anyone with this URL can post to the channel, so it is stored encrypted.',
      placeholder: 'https://hooks.slack.com/services/…',
      secret: true,
      clean: (value) => {
        const url = publicHttpsUrl(value);
        if (!/^hooks\.slack(-gov)?\.com$/.test(url.hostname) || !url.pathname.startsWith('/services/')) {
          throw new IntegrationError('Enter the Slack webhook URL. It starts with https://hooks.slack.com/services/.');
        }
        return url.toString();
      },
    },
  ],
  whenToUse: 'The visitor wants to talk to a person, or has a request our team should see.',
  testNote: 'Posts a short test message to the channel.',
  action: "Sends a message to the owner's team in Slack.",
  parameters: {
    type: 'object',
    properties: { message: text('What the team needs to know, in one to five sentences.'), ...VISITOR },
    required: ['message'],
  },
  async run(settings, args, context) {
    await postToSlack(settings, [need(args, 'message', 3000), from(args, context)].filter(Boolean).join('\n\n'), context);
    return 'The team was notified.';
  },
  async test(settings, context) {
    await postToSlack(settings, 'Test message: your AI agent can post here.', context);
    return 'A test message was posted to the channel.';
  },
};

// ------------------------------------------------------------------ notion

const NOTION = 'https://api.notion.com/v1';
const notionHeaders = (settings: IntegrationSettings) => ({
  Authorization: `Bearer ${settings['token']}`,
  'Notion-Version': '2025-09-03',
});

/** The database's data source and the name of its title column, which owners can rename. */
async function notionTarget(settings: IntegrationSettings, { http }: ActionContext) {
  const get = async (path: string) =>
    record(expectOk('Notion', await http.request({ method: 'GET', url: `${NOTION}${path}`, headers: notionHeaders(settings) })).json);
  const sources = (await get(`/databases/${settings['database']}`))['data_sources'];
  const sourceId = Array.isArray(sources) ? record(sources[0])['id'] : undefined;
  if (typeof sourceId !== 'string') throw new IntegrationError('This Notion database has no table to add to.');
  const columns = Object.entries(record((await get(`/data_sources/${sourceId}`))['properties']));
  const title = columns.find(([, column]) => record(column)['type'] === 'title')?.[0];
  if (!title) throw new IntegrationError('This Notion database has no title column.');
  return { sourceId, title };
}

const notion: SingleActionProvider = {
  id: 'notion',
  name: 'Notion',
  category: 'Productivity',
  icon: 'bi-journal-text',
  summary: 'Add notes or requests to a Notion database.',
  setup: 'Create an internal integration at notion.so/my-integrations and copy its secret. Then open the database, choose ••• → Connections, and add the integration.',
  fields: [
    { key: 'token', label: 'Integration secret', hint: 'Starts with ntn_.', secret: true },
    {
      key: 'database',
      label: 'Database link',
      hint: 'Open the database as a full page and copy its link.',
      placeholder: 'https://www.notion.so/…',
      clean: (value) => {
        const id = /([0-9a-f]{32})$/i.exec(value.split(/[?#]/)[0].replace(/-/g, ''))?.[1];
        if (!id) throw new IntegrationError('Enter the link of the Notion database.');
        return id.toLowerCase();
      },
    },
  ],
  whenToUse: 'The visitor leaves a request, an idea or feedback that should be written down.',
  action: "Adds an entry to the owner's Notion database.",
  parameters: {
    type: 'object',
    properties: { title: text('A short title.'), details: text('Everything worth keeping.'), ...VISITOR },
    required: ['title', 'details'],
  },
  async run(settings, args, context) {
    const title = oneLine(need(args, 'title'));
    const details = [need(args, 'details', 8000), from(args, context)].filter(Boolean).join('\n\n');
    const target = await notionTarget(settings, context);
    expectOk('Notion', await context.http.request({
      method: 'POST',
      url: `${NOTION}/pages`,
      headers: notionHeaders(settings),
      json: {
        parent: { type: 'data_source_id', data_source_id: target.sourceId },
        properties: { [target.title]: { title: [{ text: { content: title } }] } },
        // Notion allows 2,000 characters in one piece of text.
        children: (details.match(/[\s\S]{1,2000}/g) ?? []).map((content) => ({
          object: 'block',
          type: 'paragraph',
          paragraph: { rich_text: [{ type: 'text', text: { content } }] },
        })),
      },
    }));
    return 'The entry was saved.';
  },
  async test(settings, context) {
    await notionTarget(settings, context);
    return 'The database was found.';
  },
};

// ------------------------------------------------------------------ github

const githubHeaders = (settings: IntegrationSettings) => ({
  Authorization: `Bearer ${settings['token']}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2026-03-10',
});

/** Breaks @mentions with an invisible character, so a visitor cannot notify people on GitHub. */
const withoutMentions = (value: string) => value.replace(/@(?=\w)/g, '@\u200b');

const github: SingleActionProvider = {
  id: 'github',
  name: 'GitHub',
  category: 'Developer',
  icon: 'bi-github',
  summary: 'Open GitHub issues for bugs and feature requests.',
  setup: 'Create a fine-grained personal access token for the repository with the Issues permission set to Read and write.',
  fields: [
    { key: 'token', label: 'Access token', hint: 'Use a token that can only reach this repository.', secret: true },
    {
      key: 'repository',
      label: 'Repository',
      hint: 'Everyone can read the issues of a public repository, including what visitors write.',
      placeholder: 'owner/repository',
      clean: (value) => {
        const path = value.replace(/^https:\/\/github\.com\//i, '').replace(/(\.git)?\/*$/, '');
        if (!/^[\w-]+\/(?!\.+$)[\w.-]+$/.test(path)) throw new IntegrationError('Enter the repository as owner/repository.');
        return path;
      },
    },
  ],
  whenToUse: 'The visitor reports a bug or asks for a feature.',
  action: "Opens an issue in the owner's GitHub repository.",
  parameters: {
    type: 'object',
    properties: {
      title: text('A short summary of the problem or request.'),
      details: text('What happened or what is wanted, with the steps to see it. Leave out personal details.'),
    },
    required: ['title', 'details'],
  },
  async run(settings, args, context) {
    const title = withoutMentions(oneLine(need(args, 'title')));
    const body = withoutMentions([need(args, 'details', 8000), from({}, context)].filter(Boolean).join('\n\n'));
    const url = `https://api.github.com/repos/${settings['repository']}/issues`;
    const response = expectOk('GitHub', await context.http.request({ method: 'POST', url, headers: githubHeaders(settings), json: { title, body } }));
    return `Issue #${String(record(response.json)['number'])} was opened.`;
  },
  async test(settings, { http }) {
    const url = `https://api.github.com/repos/${settings['repository']}`;
    const repository = record(expectOk('GitHub', await http.request({ method: 'GET', url, headers: githubHeaders(settings) })).json);
    if (repository['has_issues'] === false) throw new IntegrationError('Issues are turned off for this repository.');
    return `The ${repository['private'] === false ? 'public ' : ''}repository was found.`;
  },
};

// -------------------------------------------------------------------- jira

const jiraHeaders = (settings: IntegrationSettings) => ({
  Authorization: `Basic ${Buffer.from(`${settings['email']}:${settings['token']}`).toString('base64')}`,
});

const jira: SingleActionProvider = {
  id: 'jira',
  name: 'Jira',
  category: 'Developer',
  icon: 'bi-kanban',
  summary: 'Open Jira tickets for issues and requests.',
  setup: 'Create an API token at id.atlassian.com under Security. Tickets are created as the account that owns the token.',
  fields: [
    {
      key: 'site',
      label: 'Jira site',
      hint: 'The address you use to open Jira.',
      placeholder: 'https://your-company.atlassian.net',
      destination: true,
      clean: (value) => {
        const url = publicHttpsUrl(/^https?:\/\//i.test(value) ? value : `https://${value}`);
        if (!url.hostname.endsWith('.atlassian.net')) throw new IntegrationError('Enter your Jira Cloud site. It ends with .atlassian.net.');
        return url.origin;
      },
    },
    { key: 'email', label: 'Account email', hint: 'The Atlassian account the token belongs to.' },
    { key: 'token', label: 'API token', hint: 'Not your password.', secret: true },
    {
      key: 'projectKey',
      label: 'Project key',
      hint: 'The letters at the start of its ticket numbers, such as WEB in WEB-12.',
      placeholder: 'WEB',
      clean: (value) => {
        if (!/^[a-z][a-z0-9_]*$/i.test(value)) throw new IntegrationError('Enter the project key, such as WEB.');
        return value.toUpperCase();
      },
    },
    { key: 'issueType', label: 'Ticket type', hint: 'Must exist in the project.', optional: true, default: 'Task' },
  ],
  whenToUse: 'The visitor reports a problem or asks for something our team has to follow up.',
  action: "Opens a ticket in the owner's Jira project.",
  parameters: {
    type: 'object',
    properties: { title: text('A short summary.'), details: text('Everything the team needs to act on it.'), ...VISITOR },
    required: ['title', 'details'],
  },
  async run(settings, args, context) {
    const summary = oneLine(need(args, 'title'));
    const details = [need(args, 'details', 8000), from(args, context)].filter(Boolean).join('\n\n');
    const response = await context.http.request({
      method: 'POST',
      url: `${settings['site']}/rest/api/3/issue`,
      headers: jiraHeaders(settings),
      json: {
        fields: {
          project: { key: settings['projectKey'] },
          issuetype: { name: settings['issueType'] },
          summary,
          description: {
            type: 'doc',
            version: 1,
            content: details.split(/\n+/).filter(Boolean).map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] })),
          },
        },
      },
    });
    if (response.status === 400) {
      throw new IntegrationError(`Jira did not accept the ticket. Check that "${settings['issueType']}" is a ticket type in ${settings['projectKey']} and that it has no other required fields.`);
    }
    return `Ticket ${String(record(expectOk('Jira', response).json)['key'])} was opened.`;
  },
  async test(settings, { http }) {
    const url = `${settings['site']}/rest/api/3/project/${settings['projectKey']}`;
    expectOk('Jira', await http.request({ method: 'GET', url, headers: jiraHeaders(settings) }));
    return 'The project was found.';
  },
};

// ----------------------------------------------------------------- hubspot

const HUBSPOT_CONTACTS = 'https://api.hubapi.com/crm/v3/objects/contacts';
const hubspotHeaders = (settings: IntegrationSettings) => ({ Authorization: `Bearer ${settings['token']}` });

const hubspot: SingleActionProvider = {
  id: 'hubspot',
  name: 'HubSpot',
  category: 'CRM',
  icon: 'bi-person-lines-fill',
  summary: 'Save visitors as contacts in your CRM.',
  setup: 'In HubSpot, create a private app with the scopes crm.objects.contacts.read and crm.objects.contacts.write, and copy its access token.',
  fields: [{ key: 'token', label: 'Access token', hint: 'Starts with pat-.', secret: true }],
  whenToUse: 'The visitor shares their email address and wants to hear from us.',
  action: "Saves the visitor as a contact in the owner's CRM.",
  parameters: {
    type: 'object',
    properties: {
      email: text("The visitor's email address."),
      firstName: text('First name.'),
      lastName: text('Last name.'),
      phone: text('Phone number.'),
      company: text('Company name.'),
    },
    required: ['email'],
  },
  async run(settings, args, { http }) {
    const email = need(args, 'email', 320);
    const optional = { firstname: arg(args, 'firstName'), lastname: arg(args, 'lastName'), phone: arg(args, 'phone'), company: arg(args, 'company') };
    const properties = { email, ...Object.fromEntries(Object.entries(optional).filter(([, value]) => value)) };
    const response = await http.request({ method: 'POST', url: HUBSPOT_CONTACTS, headers: hubspotHeaders(settings), json: { properties } });
    // 409: the contact exists. It is left alone, because visitors can type anyone's address.
    if (response.status !== 409) expectOk('HubSpot', response);
    return 'The contact was saved.';
  },
  async test(settings, { http }) {
    expectOk('HubSpot', await http.request({ method: 'GET', url: `${HUBSPOT_CONTACTS}?limit=1`, headers: hubspotHeaders(settings) }));
    return 'The key works.';
  },
};

// ----------------------------------------------------------------- catalog

export const PROVIDERS: readonly Provider[] = [
  googleCalendar,
  gmail,
  googleSheets,
  ...[
    webhook(
      'webhook',
      {
        name: 'Custom webhook',
        icon: 'bi-link-45deg',
        summary: 'Call any HTTPS endpoint: your own API, Zapier or Make.',
        setup: 'The agent sends the request as JSON and can use whatever text your endpoint replies with.',
      },
      'It must be reachable on the public internet.',
    ),
    webhook(
      'n8n',
      {
        name: 'n8n workflow',
        icon: 'bi-diagram-3',
        summary: 'Start an n8n workflow and use its reply.',
        setup: 'Start the workflow with a Webhook node set to POST, activate it, and copy the Production URL. Add a Respond to Webhook node if the agent should use the result.',
      },
      'Use the Production URL. The test URL only works while the editor is listening.',
    ),
    slack,
    notion,
    github,
    jira,
    hubspot,
  ].map(single),
];

export function findProvider(id: string): Provider {
  const provider = PROVIDERS.find((p) => p.id === id);
  if (!provider) throw new NotFoundException('This integration does not exist.');
  return provider;
}

/**
 * Checks and tidies what the owner entered. With `saved`, fields that were left out keep their
 * value, and so do blank secrets, which the browser never receives.
 */
export function checkSettings(provider: Provider, input: Record<string, unknown>, saved: IntegrationSettings = {}): IntegrationSettings {
  const unknown = Object.keys(input).find((key) => !provider.fields.some((f) => f.key === key));
  if (unknown) throw new IntegrationError(`${provider.name} has no setting called "${unknown}".`);

  const entered = (field: ProviderField): string => {
    const value = input[field.key] ?? '';
    if (typeof value !== 'string' || value.length > 2000) throw new IntegrationError(`${field.label} is not valid.`);
    return value.trim();
  };
  const settings: IntegrationSettings = {};
  for (const field of provider.fields.filter((f) => !f.secret)) {
    if (field.managed) {
      if (saved[field.key]) settings[field.key] = saved[field.key];
      continue;
    }
    if (field.when && settings[field.when.key] !== field.when.is) continue;
    const value = (field.key in input ? entered(field) : saved[field.key]) || field.default;
    if (value && field.options && !field.options.some((o) => o.value === value)) throw new IntegrationError(`${field.label} is not valid.`);
    if (value) settings[field.key] = field.clean ? field.clean(value) : value;
    else if (!field.optional) throw new IntegrationError(`Enter the ${field.label}.`);
  }
  const moved = provider.fields.some((f) => f.destination && saved[f.key] && saved[f.key] !== settings[f.key]);
  for (const field of provider.fields.filter((f) => f.secret)) {
    const value = entered(field);
    if (value) settings[field.key] = field.clean ? field.clean(value) : value;
    else if (saved[field.key] && moved) throw new IntegrationError(`Enter the ${field.label} again, because the address changed.`);
    else if (saved[field.key]) settings[field.key] = saved[field.key];
    else if (!field.optional) throw new IntegrationError(`Enter the ${field.label}.`);
  }
  provider.validate?.(settings);
  return settings;
}
