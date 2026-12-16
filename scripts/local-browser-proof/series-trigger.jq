def markers:
  split("\n")
  | map(sub("\r$"; ""))
  | map(select(. == "<!-- run-local-browser-feasibility -->"))
  | length;

def same_login($login):
  type == "string" and ascii_downcase == ($login | ascii_downcase);

def same_repository:
  if .pull_request.head.repo.id != null and $repository_id != "" then
    (.pull_request.head.repo.id | tostring) == $repository_id
  else
    (.pull_request.head.repo.full_name | same_login($repository))
  end;

def same_author:
  (.pull_request.user.login | same_login($actor)) and
  (.sender.login == null or (.sender.login | same_login($actor))) and
  (.pull_request.user.id == null or $actor_id == "" or
    (.pull_request.user.id | tostring) == $actor_id) and
  (.sender.id == null or $actor_id == "" or (.sender.id | tostring) == $actor_id);

def user_actor:
  [.sender.type, .pull_request.user.type] | map(select(. != null))
  | length > 0 and all(. == "User");

if .action != "edited" then "NOT_EDITED"
elif $attempt != "1" then "NOT_FIRST_ATTEMPT"
elif (same_repository | not) then "WRONG_REPOSITORY"
elif (same_author | not) then "WRONG_AUTHOR"
elif (user_actor | not) then "WRONG_ACTOR_TYPE"
elif (.pull_request.author_association | IN("OWNER", "MEMBER") | not) then "WRONG_ASSOCIATION"
elif (.changes.body | type != "object" or (has("from") | not)) then "BODY_NOT_EDITED"
elif (.pull_request.body | type != "string" or markers != 1) then "MARKER_NOT_EXACT"
elif ((.changes.body.from // "") | type != "string" or markers != 0) then "MARKER_NOT_NEW"
else "APPROVED"
end
