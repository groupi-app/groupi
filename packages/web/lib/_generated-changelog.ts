/**
 * Auto-generated changelog data from CHANGELOG.md
 * DO NOT EDIT DIRECTLY - Run 'pnpm generate:changelog' to regenerate
 *
 * Generated: 2027-01-01T00:07:05.031Z
 */

export interface ChangelogEntry {
  version: string;
  date: string;
  changes: ChangelogSection[];
}

export interface ChangelogSection {
  type: 'added' | 'changed' | 'deprecated' | 'removed' | 'fixed' | 'security' | 'general';
  items: string[];
}

export const changelog: ChangelogEntry[] = [
  {
    "version": "1.0.0",
    "date": "",
    "changes": [
      {
        "type": "added",
        "items": [
          "Save Event configuration atomically with shared drafts, and handle automatic completion and expired date polls while preserving participation history.",
          "Add bounded credentials, independent integration authorship, and delegated sign-in with consent and app review.",
          "Selected-Group delegated applicant consent and private own-context read, with synchronized TypeScript/Python SDK and versioned synthetic integration contract.",
          "Add administrator-approved Developer app branding across hosted sign-in, magic-link email, minimal onboarding and consent, with explicit account selection and safe recovery.",
          "Expose a single current community Event with explicit absence and configuration conflicts, privacy-safe participation reads, and Organizer completion, reopening, and rescheduling controls with replay-safe SDK operations.",
          "Deliver approved community-branded application decisions with trusted status returns and staff-visible, deduplicated email retries independent of admission.",
          "Add explicit per-Group announcement opt-in and staff-triggered branded Event mail with durable recipient delivery, live eligibility checks, trusted preference returns and synchronized clients.",
          "Add coordinated community exclusion with immediate access enforcement and truthful staff cleanup progress.",
          "Resume coordinated community expulsion with authority-checked cleanup, persistent staff progress and explicit reinstatement that restores no participation, invitations or announcement consent.",
          "Let verified Discord server members join or request access to events on web and mobile. Organizers can restrict admission by role, preview what Discord shares and recover from sync failures.",
          "Add formal Groups across web, mobile, the developer API, and CLI, with managed",
          "membership, applications, joining questionnaires, persistent Group tools, and",
          "explicit announcements. Keep Group Event visibility separate from invitations,",
          "Event membership, and RSVP. New Event attendees start Pending, and ownership",
          "transfers require recipient acceptance. Require explicit resolution of owned",
          "Groups and Events before account deletion.",
          "Add Group-managed Discord access with explicit member connections, role or server membership modes, durable access cleanup, and scoped API/SDK connection journeys.",
          "Add Simple, Checklist and Bring list types in Events and Groups, with creator-managed participation settings, collaborative completion attribution and quantity claims while preserving existing lists.",
          "Let post authors and moderators control replies, and let moderators pin up to three posts per Event or Group without additional notifications.",
          "Add private invite lists across web, mobile, the developer API, and CLI. Manage",
          "saved selections and explicitly send ordinary event invitations from an editable",
          "recipient draft, with inline creation and protected retries. Anonymize deleted",
          "recipients and provide Needs attention repair without changing event membership",
          "or RSVP.",
          "Retire new Group announcement and Event email sends in favor of posts, reject retired send/retry APIs and CLI sends, and redirect old management links while preserving stored records, read/status and unsubscribe compatibility.",
          "Add shared Post, Form, List and Poll creation across Events and Groups, integrate participant tools into Events, and move add-on management into Event Settings while preserving existing data.",
          "Refresh shared and page-specific components with Groupi’s sticker-book design language, consistent hierarchy, accessible actions, and feedback.",
          "Add an optional Support Groupi footer link for one-time contributions through a deployment-configured Stripe checkout."
        ]
      },
      {
        "type": "fixed",
        "items": [
          "Support validated CLI add-on participation with participant isolation and consistent app automation behavior.",
          "Add CLI cover and avatar upload, replacement, and removal with validated owned images and safe recovery.",
          "Add safe CLI posts, replies, and file attachments with shared validation and atomic updates.",
          "Add secure CLI browser login with OS credential storage and profile-isolated authentication",
          "Support delegated own community application submission, saved-snapshot editing and withdrawal with revision-safe replay, and synchronized TypeScript/Python clients.",
          "Add independent community Event Join, revision-safe RSVP and Event Leave, plus own Group departure that retains independent Event participation, with synchronized clients.",
          "Streamline Form, List and Poll editing and participation, save Poll votes directly, and use compact inline results with permission-gated Form actions.",
          "Simplify hosted OAuth consent with a clear Groupi account profile and concise access disclosures while preserving explicit permissions and account switching.",
          "Streamline Account and Developer settings, add-on authoring, Discord setup and application review with compact responsive controls and safer draft recovery.",
          "Show redirecting feedback and a safe continuation link after a consent decision while the browser returns to the requesting app.",
          "Show Discord server and profile cards with server icons, profile pictures, display names and usernames, while keeping connection problems visible.",
          "Preserve line breaks and blank lines in event descriptions.",
          "Separate Group overview, editing and management into focused pages with responsive navigation and concise contextual help.",
          "Show actionable cover photo upload errors for unsupported formats, oversized files, connection issues, and rejected uploads. Prevent tracing headers from blocking cover photo uploads.",
          "Improve Groups and Invite Lists layouts, selection feedback, and accessibility.",
          "Group approval notifications open the group directly instead of showing the application again.",
          "Let administrators configure application status return links without losing them when updating sign-in branding.",
          "Show clear restart guidance and hide stale Discord connection controls when a hosted request expires.",
          "Clarify the hosted Discord connection page with a compact app identity, clearer access details, and responsive actions.",
          "Show invite preview dates and times in the event’s saved timezone.",
          "Validate known backend and add-on data types and preserve cleared answers across web and mobile.",
          "Fix add-on completion and event-specific template behavior. Align native and REST permissions, notifications, reports, and add-on automations. Unify GDL date parsing across web, mobile, and REST with explicit timezones, overnight ranges, and daylight-saving validation. Organize add-ons and backend operations into focused modules and standardize shared workspace source consumption while preserving compiled package distribution.",
          "Fix control state announcements, action-menu labels, toast delivery, asynchronous confirmations, and misleading navigation and validation feedback.",
          "Add public privacy policy and support pages with contact information and footer links.",
          "Create an event directly from a group in one step, without sending invitations automatically.",
          "Keep event pages usable when attendee-list visibility is restricted, without requesting or exposing a roster the viewer cannot access.",
          "Fix attached tabs, compact RSVP and date controls, notification and presence indicators, unwanted surface borders, and duplicate event feedback. Move event ownership/deletion and Group management into permission-aware settings and menus.",
          "Replace event loading text with responsive skeletons that match the event page and logistics preview.",
          "Show requested app actions as checked, read-only permissions on the consent screen while keeping Allow and Deny as the explicit decision. Event selection and background access remain separate choices.",
          "Refine Group pages with clearer identity, compact tool navigation, and responsive member and shared Event layouts.",
          "Updated dependencies [35d0036]",
          "Updated dependencies [4e96ee3]",
          "Updated dependencies [eaec01b]",
          "Updated dependencies [eaec01b]",
          "Updated dependencies [49da7c2]",
          "Updated dependencies [49da7c2]",
          "Updated dependencies [49da7c2]",
          "Updated dependencies [49da7c2]",
          "Updated dependencies [f222f6f]",
          "Updated dependencies [dd246af]",
          "Updated dependencies [0b8c85c]",
          "Updated dependencies [f5a7247]",
          "Updated dependencies [81de951]",
          "Updated dependencies [35d0036]",
          "Updated dependencies [35d0036]",
          "Updated dependencies [9df172b]",
          "Updated dependencies [b09e9c1]",
          "Updated dependencies [de67671]",
          "- @groupi/shared@1.0.0"
        ]
      }
    ]
  },
  {
    "version": "0.4.0",
    "date": "",
    "changes": [
      {
        "type": "added",
        "items": [
          "Bring the native mobile app to production acceptance with native authentication and passkeys, push notifications, universal links, complete event and post workflows, attachment management, mobile-optimized parity, and signed release automation. Align the supporting Convex, shared, and web behavior for secure cross-platform authentication, linking, notifications, permissions, and preview deployments."
        ]
      },
      {
        "type": "fixed",
        "items": [
          "Fix magic-link sign-in for deep links with query parameters and reject unsafe callback redirects.",
          "Prompt users to sign in again when adding a passkey requires a fresh session.",
          "Updated dependencies [a1c2752]",
          "- @groupi/shared@0.4.0"
        ]
      }
    ]
  },
  {
    "version": "0.3.0",
    "date": "",
    "changes": [
      {
        "type": "added",
        "items": [
          "Default event RSVPs from date-poll availability and include the assigned status in date-selected notifications."
        ]
      }
    ]
  },
  {
    "version": "0.2.0",
    "date": "",
    "changes": [
      {
        "type": "added",
        "items": [
          "Refactor addon framework with scoped context, handler builder, and expanded lifecycle",
          "**Backend:**",
          "- Replace raw `AddonHandler` interface with `defineAddonHandler()` builder pattern — provides runtime validation, brand checking, and automatic try/catch wrapping for `validateConfig`",
          "- Introduce scoped `AddonContext` for standard addons (data access, event info, members, notifications) and `TrustedAddonContext` for first-party addons needing raw DB/scheduler access",
          "- Add 4 new lifecycle hooks: `onEventUpdated`, `onDataSubmitted`, `onMemberJoined`, `onMemberLeft`",
          "- Refactor existing handlers (reminders, questionnaire, bring list) to use builder pattern and scoped context",
          "- Dispatch lifecycle events from event mutations (`updateEvent`, `removeMember`, `leaveEvent`, `banMember`, `joinDiscoverableEvent`)",
          "**Frontend:**",
          "- Add validated `registerAddon()` with duplicate detection, required field checks, and gating consistency validation",
          "- Expand addon hooks with `useEnableAddon`, `useUpdateAddonConfig`, `useDisableAddon`, `useSetAddonData`",
          "- Add side-effect imports to all 4 addon rendering entry points",
          "Add extensible add-on framework for events",
          "Introduce a generic add-on system that allows optional, pluggable features to be attached to events. The framework manages lifecycle, configuration, storage, gating, and UI rendering through a handler + registry pattern on both backend and frontend.",
          "**Framework:**",
          "- New tables: `eventAddonConfigs`, `addonData`, `addonOptOuts`",
          "- Backend handler interface with lifecycle hooks (onEnabled, onDisabled, onConfigUpdated, onDateChosen, onDateReset, onEventDeleted)",
          "- Frontend registry with self-registering addon definitions",
          "- Generic hooks for addon config, data, and opt-out management",
          "- Addon gating system to require completion before accessing event content",
          "**Built-in add-ons:**",
          "- Reminders: refactored from legacy system to use the add-on framework with per-user opt-out support",
          "- Questionnaire: new add-on allowing organizers to create custom questionnaires with 7 question types (short answer, long answer, multiple choice, checkboxes, number, dropdown, yes/no); responses are gated and organizers can view all responses in a table",
          "Add Bring List add-on for coordinating what attendees bring to events",
          "Organizers can define a list of items with quantities, and attendees claim what they'll bring. Single-quantity items toggle on/off; multi-quantity items show a picker. An overview card with claim progress is visible to all members, with CSV/JSON export available to organizers. Config changes clear all claims and notify members.",
          "Add Claude Code infrastructure: hooks, custom skills, sub-agents, and agent team support",
          "**Hooks** (`.claude/settings.json`):",
          "- Auto-format edited files with prettier",
          "- Block prohibited commands (dev servers, builds, npm/yarn)",
          "- Lint design tokens after TSX edits",
          "- Changeset reminder on session stop",
          "- Enable experimental agent teams",
          "**Custom Skills** (7 new in `.claude/skills/`):",
          "- `convex-feature` — end-to-end backend feature development workflow",
          "- `web-component` — atomic component architecture with design tokens",
          "- `addon-dev` — add-on framework development process",
          "- `cross-platform-hook` — shared hook factory pattern",
          "- `test-convex` — Convex backend testing with test helpers",
          "- `security-review` — security checklist for auth, authz, and data isolation",
          "- `schema-migration` — safe schema evolution and migration patterns",
          "**Custom Sub-agents** (6 new in `.claude/agents/`):",
          "- `convex-expert` — backend development with Convex MCP tools",
          "- `ui-expert` — frontend/UI with Playwright browser tools",
          "- `test-expert` — testing across all packages",
          "- `reviewer` — read-only code review",
          "- `security-expert` — security analysis",
          "- `cicd-expert` — CI/CD, GitHub Actions, deployments",
          "Add custom addon builder and template system",
          "Users can create custom addons from templates using a visual builder with drag-and-drop field configuration.",
          "**Backend:**",
          "- New `addonTemplates` table for user-created templates with versioning and draft/published states",
          "- Custom addon handler with template validation supporting 13 field types (text, number, select, multiselect, yesno, list_item, vote, toggle, action_button, static_text, dynamic_summary, divider, info_callout)",
          "- IFTTT-style automation engine with declarative trigger → condition → action chains supporting notifications, post creation, webhooks, and data operations",
          "- Section layouts (`form` and `interactive`) with field type restrictions per layout",
          "**Frontend:**",
          "- Visual addon builder at `/addon-builder` with drag-and-drop, preview panel, and YAML editor",
          "- Template picker for event creation wizard and manage addons page",
          "- Custom addon settings page at `/settings/custom-addons`",
          "- Field editors, condition evaluator, and custom addon renderer components",
          "Add Discord integration add-on for syncing events with Discord servers",
          "Organizers can connect a Discord server to automatically create, update, and delete Discord scheduled events when Groupi event details change. Uses trusted handler context for scheduler access. Syncs event title, description, location, and date changes to Discord via the bot API.",
          "Enhance profile view dialog with block, invite, and remove actions",
          "- Add action menu to profile dialog with options to invite to event, remove friend, and block user",
          "- Include confirmation dialogs for destructive actions (remove friend, block)",
          "- Integrate invite-to-event flow directly from user profiles",
          "Add in-app event invitation system",
          "Allow users to directly invite others to events with optional messages. Invitations can be pending, accepted, or declined.",
          "- New `eventInvites` table with full CRUD operations",
          "- Invite-to-event popover accessible from profile dialogs and event pages",
          "- User search for finding people to invite",
          "- \"Invited\" tab on the events page showing pending invitations with accept/decline actions",
          "- \"Discover\" tab for browsing events shared by friends or marked as public",
          "- New notification types for EVENT_INVITE_RECEIVED and EVENT_INVITE_ACCEPTED",
          "- Combined events + invites query for efficient tab switching",
          "Invite dialog and attachment editing improvements",
          "- Remove redundant \"Save\" button from invite dialog — users now just hit Send",
          "- Preserve invite dialog state when switching between Link/Email/Username tabs",
          "- Fix post edit attachments not rendering (wrong destructuring path)",
          "- Unify attachment editing controls: existing attachments now show spoiler toggle, edit alt text/filename, and delete — same as new uploads",
          "- Remove delete icon from reply attachments when not in edit mode",
          "Add optional notes to RSVP responses, availability votes, and proposed dates",
          "- RSVP notes: attendees can add a short note (max 200 chars) when responding to an event, visible to themselves and organizers/moderators",
          "- Availability notes: users can add notes per date when marking availability",
          "- Potential datetime notes: organizers can annotate proposed event dates with notes visible to all members",
          "Improve frontend performance and optimize Convex queries and mutations",
          "Landing page now renders instantly without waiting for auth, reducing LCP from 6.2s to ~2.1s. Replaced framer-motion with CSS animations, deferred Sentry Replay and Google One Tap loading. Fixed full table scans in person lookups, merged duplicate page-load queries, batched notification fan-out, eliminated double auth calls in mutations, and added compound indexes for notification and membership queries. Upgraded Convex to 1.43.0.",
          "Add privacy controls, event visibility, and user blocking",
          "- Event visibility settings: organizers can set events to PRIVATE, FRIENDS, or PUBLIC to control who can discover and join them",
          "- User privacy settings: granular controls for who can send friend requests (everyone, event members, no one) and event invites (everyone, event members, friends, no one)",
          "- User blocking: block/unblock users to prevent them from sending friend requests or event invites",
          "- New privacy settings page under user settings",
          "- Privacy checks enforced on friend request and event invite mutations",
          "Add CSV and JSON export for questionnaire responses",
          "Organizers can export all questionnaire responses from the \"All Responses\" view via a dropdown menu. Includes a reusable export utility (`lib/export-utils.ts`) that any addon or page can use for downloading tabular data as CSV or JSON.",
          "Redesign UI with sticker journal aesthetic",
          "**Visual Updates:**",
          "- Apply sticker-style white borders and ring outlines to base UI components (Card, Badge, Avatar, Dialog, Sheet, Tabs)",
          "- Update atoms with sticker styling: PresenceIndicator, UnreadIndicator, EventDateBadge, HostingBadge, StatusIndicator",
          "- Enhance molecules: RoleBadge with solid sticker badges, EmptyState and LoadingState with sticker containers",
          "- Add new sticker components: LogoSticker, StickerIcon, StepBadge, StickerCard, StepItem",
          "**Homepage:**",
          "- Complete homepage redesign with animated sticker elements",
          "- Add \"How It Works\" section with step badges",
          "- Add feature cards with sticker-style presentation",
          "- Fix hydration error by using deterministic TypeAnimation sequence",
          "**Bug Fixes:**",
          "- Fix z-index issue where dropdown menus appeared behind popovers",
          "- Standardize destructive button styling across mobile drawers and desktop dropdowns",
          "- Consistent hover states: `hover:bg-destructive hover:text-destructive-foreground`",
          "Redesign theme settings UX with simplified two-option mode selector",
          "- Replace confusing \"Always Light\"/\"Always Dark\" terminology with cleaner \"Single Theme\" vs \"Match System\" toggle",
          "- Add expandable cards for system theme mapping that show current selection and reveal full theme gallery when clicked",
          "- Include both base themes and custom themes in expandable cards for system mode",
          "- Show unified theme list (base + custom) in single theme mode",
          "- Remove light/dark mode labels from theme cards (names are self-explanatory)",
          "- Add icons to mobile settings menu options (bell for Notifications, user for Account, palette for Appearance)"
        ]
      },
      {
        "type": "fixed",
        "items": [
          "Fix sign-in page to redirect authenticated users and show loading state",
          "Redirect authenticated users away from the sign-in page instead of showing the sign-in form. Also redirect unauthenticated users away from add-account mode and show a loading spinner during auth state determination to prevent form flash.",
          "Fix CORS error when linking Discord or Google accounts by using a relative URL instead of an absolute URL constructed from NEXT_PUBLIC_BASE_URL",
          "Fix Discord account linking in multi-session scenarios",
          "- Add `account.accountLinking` configuration to Better Auth with `trustedProviders` and `allowDifferentEmails`, fixing failures when the Discord email differs from the active account's email",
          "- Fix linked accounts UI not updating after unlinking — added `refetch` to `useLinkedAccounts` hook so the list updates instantly without a page refresh",
          "- Add error handling for OAuth callback failures on the sign-in page (reads `?error=` query params and shows user-friendly messages)",
          "- Add error handling for 4xx responses from the `/api/auth/link-social` endpoint in the linked accounts settings",
          "fix(web): improve loading states and reduce UI flashes",
          "- Fix friend request loading state: clicking \"Add\" on multiple users no longer interferes with each other's loading spinners",
          "- Fix home page redirect: show loading spinner while auth state is determined, preventing marketing page flash for logged-in users",
          "- Fix theme persistence: save system-detected theme to localStorage so theme flash only happens once for new users",
          "- Fix presence status: prevent race condition that caused status to flash from online to idle on page navigation",
          "- Make cancel friend request optimistic: UI updates immediately when cancelling a sent request",
          "Fix invite page allowing join button press before redirect when user is already an event member. The button is now disabled during the membership check, and the backend gracefully handles duplicate join attempts instead of erroring.",
          "fix(auth): handle logout gracefully without throwing errors",
          "- Fix \"Unauthenticated\" error when logging out by catching the error in getCurrentUser query",
          "- Fix avatar empty src warning by passing undefined instead of empty string",
          "- Add skeleton loading state for sign-in button during auth loading",
          "- Remove unused demo pages (1, 2, 3, 4)",
          "Fix presence/status system bugs causing inconsistent idle and lastSeen behavior",
          "- Fix IDLE status persisting after page refresh by syncing status on mount",
          "- Fix lastSeen going stale during continuous activity by removing dependency that reset the update interval",
          "- Fix expired status blocking auto-idle transitions",
          "- Fix manual IDLE being overwritten by auto-idle revert via new statusSource tracking",
          "- Fix autoIdleEnabled=false preventing revert from idle back to online",
          "Fix 20+ production bugs reported by users",
          "**Profile/Settings:**",
          "- Fix \"Remove\" button showing when no profile picture exists",
          "- Remove `signIn.social()` fallback in Discord linking that could log into wrong account",
          "**Events:**",
          "- Replace cmdk-based location input with plain input for reliable Google Places autocomplete",
          "- Add bottom margin to save button on event edit page so it clears mobile nav bar",
          "- Make invite dialog body scrollable on mobile",
          "- Fix \"Go back\" button on error pages when there's no browser history",
          "- Fix availability form navigating before mutation completes, causing poll to reappear",
          "- Remove deprecated legacy reminder field from event edit page",
          "**Add-ons:**",
          "- Allow clearing bring list quantity input (empty state before typing new number)",
          "- Cap bring list quantities at 999 and enforce max on input change",
          "**Dates:**",
          "- Update AI prompt to use \"X pm to Y pm\" format for better chrono-node parsing",
          "- Add `collisionPadding` to popover for better mobile positioning",
          "- Make calendar responsive with CSS variable `--cell-size` for mobile-friendly sizing",
          "**Posts/Replies:**",
          "- Add `dark:prose-invert` to reply content for OLED/dark theme readability",
          "- Force BlockNote editor text color to use theme foreground color",
          "- Make reply edit/delete menu button visible on mobile (not hover-only)",
          "- Show attachments when editing replies",
          "- Hide placeholder text on non-first blocks in BlockNote editor",
          "- Remove debug console.log statements from reply component",
          "- Update post editor loading skeletons to match real page layout (no toolbar)",
          "**Other Users:**",
          "- Fix mutual events dialog layout on mobile with stacked flex layout",
          "**Themes:**",
          "- Consolidate contrast warning and success toasts to prevent stacking",
          "- Replace fixed mobile preview with collapsible preview inside drawer",
          "fix(web): respect system theme preference and hide settings sidebar on mobile",
          "- Fix theme defaulting to light instead of respecting system preference on initial load",
          "- Add effect to sync system preference after SSR hydration",
          "- Hide settings sidebar on mobile for all settings pages, not just root",
          "Simplify email invite dialog to a single-step workflow: add emails to list and send invites in one action, removing the confusing intermediate \"Save\" step and \"Pending\" badge",
          "Add custom addons settings navigation and UI refinements",
          "Add \"Add-ons\" link with experimental badge to settings navigation. Add blocks icon for addon builder. Minor badge, calendar, and settings template styling improvements."
        ]
      }
    ]
  },
  {
    "version": "0.1.0",
    "date": "Initial Release",
    "changes": [
      {
        "type": "general",
        "items": [
          "Initial development version of Groupi."
        ]
      }
    ]
  }
];
