#!/usr/bin/env node
// Batch-generates phrase audio with ElevenLabs into public/audio/{phraseId}_{langCode}.mp3
//
// Usage (from babel-fish-app/):
//   node scripts/generate-audio.mjs --dry-run                 count characters and estimate cost, no key needed
//   ELEVENLABS_API_KEY=... node scripts/generate-audio.mjs --check
//                                                             list models and confirm each language is supported
//   ELEVENLABS_API_KEY=... node scripts/generate-audio.mjs --lang zh-HK --ids staff_general_1,staff_general_5
//                                                             pilot a few phrases in one language
//   ELEVENLABS_API_KEY=... node scripts/generate-audio.mjs --lang zh-HK,ne-NP
//                                                             full run for those languages
//
// Flags:
//   --lang a,b    language codes to generate (default: every language in audio-config.json with a voiceId)
//   --ids a,b     only these phrase ids
//   --force       overwrite clips that already exist (default: skip them)
//   --force-lang a,b  overwrite existing clips for these languages only
//   --auto-voices  for any language with no voiceId, pick a voice from the ElevenLabs Voice Library
//                  that speaks it, add it to your account and save its ID in audio-config.json
//   --dry-run     print what would be generated, with character totals, and call nothing
//   --check       call GET /v1/models and report whether each configured model lists each language
//
// The API key is read from ELEVENLABS_API_KEY and never printed or written to disk.
// Node 18+ is required (built-in fetch). No npm packages are needed.

import { readFile, writeFile, access, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, '..');
const audioDir = path.join(appDir, 'public', 'audio');
const API = process.env.ELEVENLABS_API_BASE || 'https://api.elevenlabs.io/v1';
const PRICE_PER_1K_CHARS_USD = 0.08; // ElevenLabs API list price for v4, v3 and Multilingual v2

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i !== -1 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1].split(',').map(s => s.trim()).filter(Boolean) : null;
};

async function loadPhrases() {
  // initialPhrases.js is an ES module without "type": "module" in package.json, so load it from source.
  const src = await readFile(path.join(appDir, 'src', 'utils', 'initialPhrases.js'), 'utf8');
  const mod = await import('data:text/javascript;charset=utf-8,' + encodeURIComponent(src));
  return mod.initialPhrases;
}

async function exists(p) {
  try { await access(p); return true; } catch { return false; }
}

async function api(pathname, init = {}) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error('ELEVENLABS_API_KEY is not set.');
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch(`${API}${pathname}`, {
      ...init,
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json', ...(init.headers || {}) },
    });
    if (res.status === 429 || res.status >= 500) {
      const wait = 2000 * attempt;
      console.warn(`  ${res.status} from ElevenLabs, retrying in ${wait / 1000}s`);
      await new Promise(r => setTimeout(r, wait));
      continue;
    }
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`ElevenLabs ${res.status}: ${body.slice(0, 400)}`);
    }
    return res;
  }
  throw new Error('ElevenLabs kept returning errors after 4 attempts.');
}

// Pick a Voice Library voice for one language, add it to the account and return its ID
async function pickVoice(code, lang) {
  const tries = [];
  if (lang.libraryLanguage) tries.push(`language=${encodeURIComponent(lang.libraryLanguage)}`);
  if (lang.librarySearch) tries.push(`search=${encodeURIComponent(lang.librarySearch)}`);
  for (const q of tries) {
    const res = await api(`/shared-voices?page_size=50&${q}`);
    const { voices = [] } = await res.json();
    const usable = voices.filter(v => v.voice_id && (v.public_owner_id || v.owner_id) && v.free_users_allowed !== false);
    const native = usable.filter(v => !v.language || v.language === lang.libraryLanguage);
    const pool = native.length ? native : usable;
    if (!pool.length) continue;
    const score = v => (v.cloned_by_count || 0) + (v.usage_character_count_1y || 0) / 1000;
    const pick = pool.sort((a, b) => score(b) - score(a))[0];
    const owner = pick.public_owner_id || pick.owner_id;
    const added = await api(`/voices/add/${encodeURIComponent(owner)}/${encodeURIComponent(pick.voice_id)}`, {
      method: 'POST',
      body: JSON.stringify({ new_name: `Babel Fish ${lang.name}` }),
    });
    const { voice_id } = await added.json();
    console.log(`${code}: picked "${pick.name}" (${[pick.language, pick.accent, pick.gender].filter(Boolean).join(', ') || 'no details'}), added as Babel Fish ${lang.name}`);
    return voice_id || pick.voice_id;
  }
  throw new Error(`${code}: found no Voice Library voice for ${lang.name}. Pick one on the ElevenLabs site and paste its ID into scripts/audio-config.json.`);
}

async function main() {
  const config = JSON.parse(await readFile(path.join(here, 'audio-config.json'), 'utf8'));
  const phrases = await loadPhrases();
  const wantLangs = opt('lang') || Object.keys(config.languages);
  const wantIds = opt('ids');
  const dryRun = flag('dry-run');

  for (const code of wantLangs) {
    if (!config.languages[code]) throw new Error(`No entry for ${code} in scripts/audio-config.json`);
  }

  if (flag('check')) {
    const res = await api('/models');
    const models = await res.json();
    for (const code of wantLangs) {
      const lang = config.languages[code];
      const model = models.find(m => m.model_id === (lang.modelId || config.defaultModelId));
      if (!model) { console.log(`${code}: model ${lang.modelId || config.defaultModelId} not found on this account`); continue; }
      const names = (model.languages || []).map(l => `${l.language_id}:${l.name}`);
      const hit = names.filter(n => (lang.matchNames || []).some(m => n.toLowerCase().includes(m.toLowerCase())));
      console.log(`${code} (${lang.name}) on ${model.model_id}: ${hit.length ? 'listed as ' + hit.join(', ') : 'NOT LISTED, test before a full run'}`);
    }
    return;
  }

  if (flag('auto-voices') && !dryRun) {
    let changed = false;
    for (const code of wantLangs) {
      if (config.languages[code].voiceId) continue;
      config.languages[code].voiceId = await pickVoice(code, config.languages[code]);
      changed = true;
    }
    if (changed) await writeFile(path.join(here, 'audio-config.json'), JSON.stringify(config, null, 2) + '\n');
  }

  const forceLangs = opt('force-lang') || [];
  await mkdir(audioDir, { recursive: true });
  let totalChars = 0, made = 0, skipped = 0, missing = 0;

  for (const code of wantLangs) {
    const lang = config.languages[code];
    if (!dryRun && !lang.voiceId) {
      console.log(`${code}: no voiceId in audio-config.json, skipping`);
      continue;
    }
    const modelId = lang.modelId || config.defaultModelId;
    console.log(`\n${code} (${lang.name}) with ${modelId}${lang.voiceId ? `, voice ${lang.voiceId}` : ''}`);

    for (const phrase of phrases) {
      if (wantIds && !wantIds.includes(phrase.id)) continue;
      const text = (phrase.translations?.[code] || '').trim();
      if (!text) { missing++; continue; }
      const out = path.join(audioDir, `${phrase.id}_${code}.mp3`);
      if (!flag('force') && !forceLangs.includes(code) && await exists(out)) { skipped++; continue; }
      totalChars += text.length;
      if (dryRun) { console.log(`  would make ${path.basename(out)} (${text.length} chars)`); continue; }

      const body = {
        text,
        model_id: modelId,
        voice_settings: { ...config.voiceSettings, ...(lang.voiceSettings || {}) },
      };
      if (lang.languageCode) body.language_code = lang.languageCode;
      if (config.seed !== undefined) body.seed = config.seed;

      const res = await api(`/text-to-speech/${encodeURIComponent(lang.voiceId)}?output_format=${config.outputFormat}`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      await writeFile(out, Buffer.from(await res.arrayBuffer()));
      made++;
      console.log(`  made ${path.basename(out)}`);
      await new Promise(r => setTimeout(r, 300));
    }
  }

  const usd = (totalChars / 1000) * PRICE_PER_1K_CHARS_USD;
  console.log(`\n${dryRun ? 'Would generate' : 'Generated'} ${dryRun ? '' : made + ' clips, '}${totalChars} characters (about US$${usd.toFixed(2)} at API list price, or the same number of credits on a plan).`);
  console.log(`Skipped ${skipped} existing clips. ${missing} phrase/language pairs have no translation yet.`);
}

main().catch(err => { console.error(err.message); process.exit(1); });
