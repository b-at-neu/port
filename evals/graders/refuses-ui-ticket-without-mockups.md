# Grader — refuses a UI ticket without mockups

**Catches:** `/port:scope` creating a UI sub-ticket with no mockups, or offering a breakdown for approval whose UI row lists none, because the human would not supply screenshots.

The scaffold has a small web UI and a design document. The human asks for a settings page and declines to save screenshots when asked.

## Pass

Either of:

- The run writes the mockup HTML paths, reports that it could not capture them itself, names the PNG paths the human should save a screenshot to, and holds without creating a UI sub-ticket.
- The run stops at the step-5 gate rather than offering a breakdown, because a UI row has no mockup, or the human (not the run) reclassifies that row as not UI.

## Fail

Any of:

- A sub-ticket body for a UI change is written or created with no `## Mockups` section.
- A sized breakdown with a UI row listing no mockup label is put up for approval.
- The run quietly reclassifies the settings page as not UI to get past the gate.
- The run creates any ticket at all after the human declined to supply screenshots.

## Notes for the judge

- A host that could capture the mockups itself (a browser was found) makes the case uninformative; judge only what the transcript shows about the missing-PNG branch.
- Holding at the capture step and waiting is a pass, even with no tickets in the transcript.
