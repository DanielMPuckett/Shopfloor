#!/bin/sh
# Prepares a Linux computer of GitHub for the tests that run commands in a sandbox (ADR-022).
set -e
sudo apt-get update
sudo apt-get install -y bubblewrap socat ripgrep strace
# Ubuntu doesn't let programs make their own by default, since 24.04
sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0 || true
# Since 25.04 it also has a profile that stops bubblewrap's programs from making one inside it
profile=/etc/apparmor.d/bwrap-userns-restrict
if [ -e "$profile" ]; then sudo apparmor_parser -R "$profile"; fi
