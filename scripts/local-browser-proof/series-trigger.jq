def markers:
  split("\n")
  | map(sub("\r$"; ""))
  | map(select(. == "<!-- run-local-browser-feasibility -->"))
  | length;

.action == "edited" and
(.changes.body | type == "object" and has("from")) and
(.pull_request.body | type == "string" and markers == 1) and
((.changes.body.from // "") | type == "string" and markers == 0)
