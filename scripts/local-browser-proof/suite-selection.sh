# Sourced by the runner for both discovery and execution.
suite_options=()
case "$mode:$partition" in
  *:all) suite_filter=() ;;
  suite:shared) suite_filter=('content/shared-content\.spec\.ts$') ;;
  suite:shared-desktop|suite:shared-narrow)
    suite_filter=('content/shared-content\.spec\.ts$')
    # The complementary selection also picks up new journeys. Full discovery
    # stays unfiltered so the aggregate still detects omissions and overlap.
    if [[ "$partition" == shared-narrow ]]; then
      suite_options=(--grep 'narrow drawer')
    else
      suite_options=(--grep-invert 'narrow drawer')
    fi
    ;;
  suite:permissions) suite_filter=('permissions/event-group\.spec\.ts$') ;;
  suite:accessibility) suite_filter=('[/\\]accessibility[/\\]') ;;
  suite:auth) suite_filter=('[/\\]auth[/\\]') ;;
  suite:events) suite_filter=('^(?!.*(?:[/\\](?:accessibility|auth)[/\\]|(?:content/shared-content|permissions/event-group)\.spec\.ts$)).*') ;;
  suite:remaining) suite_filter=('^(?!.*(?:content/shared-content|permissions/event-group)\.spec\.ts$).*') ;;
  *) exit 64 ;;
esac
