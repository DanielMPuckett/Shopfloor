set +e
export GROK_HOME=$(mktemp -d); export XAI_API_KEY=none NO_PROXY=127.0.0.1
C=$(mktemp -d); cd $C; git init -q
printf '[models]\ndefault="fake"\n[model.fake]\nmodel="fake"\nbase_url="http://127.0.0.1:9/v1"\napi_key="k"\napi_backend="chat_completions"\ncontext_window=100000\nmax_retries=0\n' > $GROK_HOME/config.toml
which -a grok bwrap; bwrap --version; uname -r; cat /sys/kernel/security/lsm; echo
(time timeout 10 bwrap --ro-bind / / --dev /dev --proc /proc true) 2>&1; echo "bwrap $?"
RUST_LOG=debug timeout 25 grok --no-auto-update --sandbox workspace --always-approve --output-format streaming-json --debug-file $C/d.log -p hi </dev/null > $C/out 2> $C/err & P=$!
sleep 20; ps -eo pid,ppid,stat,wchan:30,etime,args | grep -E "grok|bwrap" | grep -v grep | cut -c1-600
for p in $(pgrep -f 'grok|bwrap'); do echo "== $p $(cat /proc/$p/comm) $(cat /proc/$p/syscall)"; cat /proc/$p/task/*/wchan 2>/dev/null | tr '\n' ' '; done
wait $P; echo "exit $?"; head -c 1500 $C/out; echo; tail -c 3000 $C/err; echo; tail -8 $C/d.log | cut -c1-400; 
timeout 20 strace -f -tt -o $C/st grok --no-auto-update --sandbox workspace --always-approve -p hi </dev/null >/dev/null 2>&1; wc -l $C/st; tail -40 $C/st | cut -c1-260; grep -c . $C/st; awk '{print $3}' $C/st | cut -d'(' -f1 | sort | uniq -c | sort -rn | head
