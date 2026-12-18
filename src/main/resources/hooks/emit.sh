#!/bin/sh
# Switchyard status hook for GitHub Copilot CLI.
#
# Copilot runs this at lifecycle points (session start, agent stop, ...). It writes one small event file
# so Switchyard can show what each Task's agent is doing. It does nothing for Copilot sessions that
# Switchyard did not start, and it never keeps the text of your prompts.
#
# Usage: emit.sh <eventName>      (Copilot's JSON payload arrives on stdin)

event="$1"
dir="${SWITCHYARD_EVENTS_DIR:-$HOME/.switchyard/events}"

input=""
if [ ! -t 0 ]; then
  input="$(cat 2>/dev/null)"
fi

# Only act for sessions started by Switchyard: its task variable is set, or the folder is a Switchyard worktree.
if [ -z "$SWITCHYARD_TASK" ]; then
  case "$PWD$input" in
    *.switchyard*) ;;
    *) exit 0 ;;
  esac
fi

# Never keep prompt text.
if [ "$event" = "userPromptSubmitted" ]; then
  input=""
fi

esc() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'; }

mkdir -p "$dir" 2>/dev/null || exit 0
name="$(date +%s)-$$-$event"
tmp="$dir/.$name.tmp"
{
  printf '{"event":"%s","task":"%s","pwd":"%s"}\n' "$(esc "$event")" "$(esc "$SWITCHYARD_TASK")" "$(esc "$PWD")"
  printf '%s\n' "$input"
} > "$tmp" 2>/dev/null && mv "$tmp" "$dir/$name.evt"
exit 0
