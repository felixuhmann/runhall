#!/bin/bash
# Kills every process whose environment has an entry that matches $1. Prints how many it found.
# Without the right SYS_PTRACE not even root may look into the processes of others, so this looks once as
# each user that has any.
found=0
for owner in $(stat -c %u:%g /proc/[0-9]* 2>/dev/null | sort -u); do
  pids=$(setpriv --reuid="${owner%:*}" --regid="${owner#*:}" --clear-groups \
    grep -lszE -- "$1" /proc/[0-9]*/environ | cut -d/ -f3)
  [ -z "$pids" ] || kill -KILL $pids 2>/dev/null
  found=$((found + $(echo "$pids" | wc -w)))
done
echo "$found"
