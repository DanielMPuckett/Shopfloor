set +e
export GROK_HOME=$(mktemp -d) NO_PROXY=127.0.0.1
C=$(mktemp -d); cd $C; git init -q
. /etc/os-release; echo "## $PRETTY_NAME $(uname -r) $(bwrap --version)"
printf '[models]\ndefault="fake"\n[model.fake]\nmodel="fake"\nbase_url="http://127.0.0.1:9/v1"\napi_key="k"\napi_backend="chat_completions"\ncontext_window=100000\nmax_retries=0\n' > $GROK_HOME/config.toml
G="grok --no-auto-update --always-approve -p hi"
t() { echo "## $1"; shift; local s=$(date +%s); "$@" </dev/null >$C/out 2>&1; echo "$(($(date +%s)-s))s $(tail -c 120 $C/out | tr '\n' ' ')"; }
t workspace timeout 10 $G --sandbox workspace
t devbox timeout 10 $G --sandbox devbox
t read-only timeout 10 $G --sandbox read-only
t strict timeout 10 $G --sandbox strict
t sh timeout 10 env SHELL=/bin/sh $G --sandbox workspace
t setsid timeout 10 setsid -w $G --sandbox workspace
t script timeout 10 script -qec "$G --sandbox workspace" /dev/null
t nohooks timeout 10 env GROK_CLAUDE_HOOKS_ENABLED=0 GROK_CURSOR_HOOKS_ENABLED=0 $G --sandbox workspace
RUST_LOG=trace timeout 10 $G --sandbox workspace --debug-file $C/d.log </dev/null >/dev/null 2>&1
echo "## log"; grep -vi 'fetch\|Connection{\|BatchSpan\|hyper\|h2::' $C/d.log | sed 's/startup:startup.session_create:[^ ]*//; s/timer{[^}]*}:*//g' | cut -c1-260 | tail -12
timeout 10 strace -f -tt -s 200 -o $C/st $G --sandbox workspace </dev/null >/dev/null 2>&1
echo "## failed calls"; grep -E 'EACCES|EPERM|EAGAIN|EXDEV|ENOSYS' $C/st | grep -vE 'futex|recv|epoll|accept|read\(' | sed 's/^[0-9]* *[0-9:.]* //' | sort | uniq -c | sort -rn | head -25
echo "## clone/pty/landlock"; grep -E 'landlock|seccomp|ptmx|clone3?\(.*(CLONE_VFORK|SIGCHLD)|vfork|inotify_init|fanotify|connect\(|socketpair|flock|fcntl.*SETLK' $C/st | cut -c1-240 | tail -40
