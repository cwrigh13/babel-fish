#!/bin/bash
# Babel Fish: makes every missing phrase clip with ElevenLabs, then commits and pushes it to GitHub.
# Run on a Mac in Terminal:  bash ~/Downloads/make-all-audio.sh
set -e
command -v git >/dev/null || { echo "git is not installed. Run: xcode-select --install"; exit 1; }
command -v node >/dev/null || { echo "Node.js is not installed. Get the LTS installer from nodejs.org, then run this again."; exit 1; }
DIR="$HOME/babel-fish-audio"
if [ -d "$DIR/.git" ]; then
  git -C "$DIR" checkout -q main && git -C "$DIR" pull -q
else
  git clone -q https://github.com/cwrigh13/babel-fish.git "$DIR"
fi
cd "$DIR"
# Use the newest audio script (adds automatic voice picking)
git fetch -q origin claude/auto-voices
git checkout -q origin/claude/auto-voices -- babel-fish-app/scripts
cd babel-fish-app
printf "Paste your ElevenLabs API key (it won't show on screen), then press Return: "
read -rs ELEVENLABS_API_KEY; echo
export ELEVENLABS_API_KEY
LANGS="zh-HK,ne-NP,el-GR,ar-SA,mk-MK,es-ES,it-IT,id-ID,zh-CN"
node scripts/generate-audio.mjs --check --lang "$LANGS"
node scripts/generate-audio.mjs --auto-voices --lang "$LANGS" --force-lang zh-CN
unset ELEVENLABS_API_KEY
cd "$DIR"
git add babel-fish-app/public/audio babel-fish-app/scripts
git commit -q -m "Add ElevenLabs audio for nine languages and automatic voice picking"
git push -q origin main
echo
echo "Done: the clips are on GitHub. Tell Claude in the Babel Fish chat and it will put them live."
