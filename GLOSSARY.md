# Groupi

Shared language for Groupi's event planning and participation features across
its web, mobile, and command-line interfaces.

## Language

**Organizer**:
An event member with the organizer role. This role applies to that event, not to
administration of the Groupi installation.
_Avoid_: Event admin

**Moderator**:
An event member with the moderator role, whose event-management permissions are
distinct from those of an organizer or attendee.

**Platform administrator**:
A user with administrative authority over a Groupi installation, distinct from
an organizer or moderator of an individual event.
_Avoid_: Event admin

**Add-on**:
An optional event capability, such as reminders, a questionnaire, or a bring list.

**Add-on template**:
A reusable definition of a custom add-on. Editing it does not automatically
change event add-ons already created from it.

**Event add-on**:
An add-on configured for a particular event. A custom event add-on uses that
event's saved version of its template, which can differ from versions used by
other events.

**Groupi Date Language (GDL)**:
A compact language for expressing proposed event dates, times, durations, and
recurrences. Relative expressions are interpreted against a reference time and
timezone.
