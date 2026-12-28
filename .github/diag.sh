set +e
export GROK_HOME=$(mktemp -d) NO_PROXY=127.0.0.1
C=$(mktemp -d); cd $C; git init -q
printf '[models]\ndefault="fake"\n[model.fake]\nmodel="fake"\nbase_url="http://127.0.0.1:9/v1"\napi_key="k"\napi_backend="chat_completions"\ncontext_window=100000\nmax_retries=0\n' > $GROK_HOME/config.toml
G="grok --no-auto-update --always-approve -p hi"
t() { local s=$(date +%s); "$@" </dev/null >$C/out 2>&1; echo "$(($(date +%s)-s))s exit $? $(tail -c 150 $C/out | tr '\n' ' ')"; }
echo "## plain"; t timeout 15 $G
echo "## sandbox"; t timeout 15 $G --sandbox workspace
echo "## sandbox, clean env"; t timeout 15 env -i PATH=$PATH HOME=$HOME GROK_HOME=$GROK_HOME $G --sandbox workspace
echo "## sandbox, short PATH"; t timeout 15 env PATH=$(dirname $(which grok)):/usr/bin:/bin $G --sandbox workspace
echo "## sandbox, empty HOME"; mkdir $C/h; t timeout 15 env HOME=$C/h $G --sandbox workspace
echo "## in home folder"; mkdir -p ~/zz; cd ~/zz; git init -q; t timeout 15 $G --sandbox workspace; cd $C
echo "## landlock/bwrap alone"; t timeout 15 bwrap --cap-drop ALL --bind / / --dev-bind /dev /dev $G
timeout 15 $G --sandbox workspace --debug-file $C/d.log </dev/null >/dev/null 2>&1
grep -v 'fetch_models\|fetch models\|Connection{\|BatchSpan' $C/d.log | cut -c1-330 | tail -25
timeout 15 strace -f -tt -o $C/st $G --sandbox workspace </dev/null >/dev/null 2>&1
echo "## paths"; grep -E 'readlink\(' $C/st | grep -oE '"[^"]+"' | awk -F/ '{print $2"/"$3"/"$4"/"$5}' | sort | uniq -c | sort -rn | head -12
echo "## execs"; grep execve $C/st | grep -v ENOENT | cut -c1-300 | tail -15
echo "## last useful"; grep -vE 'exited|SIGTERM|futex|epoll|nanosleep|readlink|resumed|clock|killed' $C/st | grep -v 'x.ai' | tail -30 | cut -c1-260
