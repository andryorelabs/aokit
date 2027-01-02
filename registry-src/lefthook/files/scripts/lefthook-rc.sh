# lefthook sources this file before it runs a hook.
# scripts/pre-commit.ts sets unstaged hunks aside itself. lefthook would do it too, and put them
# back by line number, which is wrong once the staged content has been formatted.
case "$0" in
  *pre-commit) set -- "$@" --no-stage-fixed ;;
esac
