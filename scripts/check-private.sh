#!/bin/sh
# Reads text and fails when it holds something private, such as an address or a key.
# Usage: sh scripts/check-private.sh < file
# Words of your own, one per line, go in .private-words, which is never committed.

root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)

# Made-up values and addresses that mean the same on every computer
known='192\.0\.2\.[0-9]+|198\.51\.100\.[0-9]+|203\.0\.113\.[0-9]+|127(\.[0-9]+){3}|0\.0\.0\.0|255(\.[0-9]+){3}'
known="$known|[a-z0-9._%+-]+@([a-z0-9-]+\.)*example\.(com|org|net)|git@github\.com|[a-z0-9._-]+@[0-9]x\.[a-z]+"
known="$known|/users/(me|new|public|password|authenticatebyname)"

private='[a-z0-9-]+\.ts\.net'
private="$private|[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}"
private="$private|(^|[^0-9.])([0-9]{1,3}\.){3}[0-9]{1,3}([^0-9.]|\$)"
private="$private|[a-z]:[\\/]+users[\\/]+[a-z0-9]"
private="$private|(^|[^a-z0-9])/(home|users)/[a-z0-9]+"
private="$private|(api_?key|token|secret|password)[\"']?[[:space:]]*[:=][[:space:]]*[\"'\`]?[a-z0-9_+/-]{20,}"
private="$private|gh[pousr]_[a-z0-9]{20,}|github_pat_[a-z0-9_]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY"

text=$(tr -d '\r')
found=$(printf '%s\n' "$text" | sed -E "s#$known#made-up#gI" | grep -aniE -e "$private")

if [ -f "$root/.private-words" ]; then
  # Both sides in lowercase, because grep -iF crashes in Git for Windows and then finds nothing
  words=$(tr -d '\r' < "$root/.private-words" | grep -v '^[[:space:]]*$' | tr '[:upper:]' '[:lower:]')
  if [ -n "$words" ]; then
    found="$found
$(printf '%s\n' "$text" | tr '[:upper:]' '[:lower:]' | grep -anF -e "$words")"
  fi
fi

found=$(printf '%s\n' "$found" | grep -v '^$' | sort -un | cut -c1-200)
[ -z "$found" ] && exit 0
printf 'Looks private:\n%s\n' "$found" >&2
exit 1
