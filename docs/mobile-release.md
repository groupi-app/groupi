# Mobile Build, Device Test, and Release

Groupi uses EAS Build for signed native artifacts and EAS Workflows for
cross-platform Maestro smoke tests and store delivery. Run EAS commands from
`packages/mobile`, which is the Expo app root in this monorepo.

## Build profiles

`packages/mobile/eas.json` defines the release progression:

| Profile           | Signing                    | Backend     | Purpose                                     |
| ----------------- | -------------------------- | ----------- | ------------------------------------------- |
| `ios-simulator`   | None                       | Development | Local simulator development                 |
| `e2e-test`        | None                       | Preview     | Automated preview Maestro tests             |
| `preview`         | EAS-managed device signing | Staging     | Physical-device preview testing             |
| `production-test` | None                       | Production  | Non-mutating hosted production smoke tests  |
| `acceptance`      | EAS-managed device signing | Production  | Installable production acceptance artifacts |
| `production`      | EAS-managed store signing  | Production  | Store submission                            |

Production build numbers use EAS remote versioning and auto-increment. Android
automated submission is deliberately limited to the completed Google Play
internal-test track. iOS submission uploads to App Store Connect/TestFlight;
promotion beyond internal testing remains an explicit store-console action.

Preview, acceptance, production-test, and production builds use isolated EAS
Update channels. The app uses an explicit native runtime version that stays
stable across JavaScript-only releases, so styling, copy, behavior, and
compatible bundled assets can be delivered over the air. Native dependency or
configuration changes must increment that runtime and ship in a new signed
binary. See `docs/mobile-update-boundary.md` for the audited
server/update/native boundary.

## One-time Expo and signing setup

The app is linked to
[`@groupi-app/groupi-mobile`](https://expo.dev/accounts/groupi-app/projects/groupi-mobile)
with project ID `15aeaffd-755c-4f24-96b9-dd9f1bc25e6f`. Install EAS CLI and
sign in to the Groupi Expo owner account. Do not commit access tokens, signing
keys, provisioning profiles, or store service-account JSON files.

```bash
cd packages/mobile
eas login
eas credentials:configure-build --platform android --profile production
eas credentials:configure-build --platform ios --profile production
```

The checked-in linking configuration uses Apple prefix `X2HQQURT9V` and bundle
ID `com.groupi.mobile`, and the native configuration declares Associated Domains.
Before building, verify the matching App ID, entitlements, certificates,
provisioning profiles, and EAS-managed Android/iOS credentials in the owner
accounts. Source configuration alone does not establish current signing readiness.
The dated activation record below describes earlier account verification.

Set these public variables in the corresponding EAS environments.

| Variable                      | Preview environment (staging)           | Production environment                         |
| ----------------------------- | --------------------------------------- | ---------------------------------------------- |
| `EXPO_PUBLIC_BASE_URL`        | `https://test.groupi.gg`                | `https://www.groupi.gg`                        |
| `EXPO_PUBLIC_BETTER_AUTH_URL` | `https://test.groupi.gg`                | `https://www.groupi.gg`                        |
| `EXPO_PUBLIC_CONVEX_URL`      | `https://zany-rooster-824.convex.cloud` | `https://trustworthy-warthog-524.convex.cloud` |

Configure each Convex deployment's `SITE_URL` to match its web origin. For
production passkeys, configure `PASSKEY_RP_ID=www.groupi.gg`,
`PASSKEY_RP_NAME=Groupi`, and
`PASSKEY_ANDROID_ORIGINS=android:apk-key-hash:w873D1alwFLJfrrUMIICkiPFCLB24Qxk0lZVeigieX8`.
Authentication requires a valid relying-party configuration and a registered
Android certificate origin.

The EAS validation jobs resolve Expo app configuration using the same EAS
environment as the build profile before Android or iOS builds begin.
The `preview`, `acceptance`, `production-test`, and `production` profiles
reject missing or mismatched destinations and project IDs during app
configuration. If a destination changes, update the approved origin in
`packages/mobile/app.config.ts` and its tests along with the hosted EAS variable.

The build worker provides `EAS_BUILD_PROJECT_ID`. Local development may set
`EAS_PROJECT_ID` in the ignored `packages/mobile/.env.local` file. Configure
the matching Convex deployment with this project ID in
`EXPO_ALLOWED_PROJECT_IDS` and `com.groupi.mobile` in
`EXPO_ALLOWED_APP_IDS` before physical push testing.

For GitHub dispatch, add the repository secrets `EXPO_TOKEN` and
`EAS_PROJECT_ID`. Connect the EAS project to this GitHub repository if the
`mobile-e2e` pull-request label trigger should run directly in EAS.

## Automated pipelines

The GitHub **Mobile Build and Release** workflow exposes five manual choices:

- `e2e-tests`: unsigned Android emulator and iOS Simulator builds, followed by
  Maestro on both platforms;
- `signed-preview`: EAS-signed installable builds for physical-device QA;
- `production-acceptance`: source-gated, signed installable artifacts connected
  to production, without any store submission;
- `production-e2e`: non-mutating Android/iOS hosted smoke tests against the
  production environment;
- `release-internal`: signed store builds, Android internal-track release, and
  iOS App Store Connect upload.

Before running hosted Maestro jobs, verify that the Expo account has the required
plan entitlement and that the selected workflow passes the current hosted
validator. Checked-in workflow definitions do not establish account access or a
successful remote run. Signed preview, production acceptance, and internal release
workflows use build/submit jobs rather than Maestro jobs; verify their signing and
store prerequisites separately.

The same pipelines can be run directly from the app directory:

```bash
pnpm test:e2e
pnpm test:e2e:production
pnpm build:preview
pnpm build:acceptance
pnpm release:internal
```

Preview E2E builds read the EAS `preview` environment, and production E2E builds
read the EAS `production` environment. The checked-in Maestro flows cover
cold launch, the native authentication surface, client-side email validation,
signed-out invite/protected routing, and process recovery. The preview workflow
also includes an authenticated fixture that signs in with a one-time test code,
opens a seeded event and post, and cleans up its records. It requires a reachable
E2E-enabled backend and fixture credentials; its presence does not establish a
successful hosted run. Real provider sign-in, physical push delivery, and the
remaining authenticated journeys require separate acceptance evidence.

Production E2E intentionally excludes the authenticated fixture because that
fixture creates and removes records. It runs only signed-out, non-destructive
smoke, routing, invite-return, and process-recovery flows. Authenticated
production acceptance is a manual test with dedicated test accounts after the
signed `acceptance` artifacts install.

Run the structural release guard without contacting EAS:

```bash
pnpm release:check
```

After a changeset version bump, `pnpm changeset:version` synchronizes the Expo,
Android, and iOS marketing versions automatically. Run
`pnpm mobile:sync-version` after changing the mobile package version by hand.

## Universal-link trust files

The native app claims `www.groupi.gg`, so the website must publish association
files derived from the actual signing identities. The Apple application prefix
was verified in the developer portal as `X2HQQURT9V`. The checked-in Android
certificate is the EAS-managed certificate used for signed preview and direct
production artifacts:

- SHA-256 fingerprint:
  `C3:CE:F7:0F:56:A5:C0:52:C9:7E:BA:D4:30:82:02:92:23:C5:08:B0:76:E1:0C:64:D2:56:55:7A:28:22:79:7F`
- Android passkey origin:
  `android:apk-key-hash:w873D1alwFLJfrrUMIICkiPFCLB24Qxk0lZVeigieX8`

When Google Play App Signing is provisioned, add its **app-signing** SHA-256
fingerprint to `linking.config.json` alongside the EAS certificate. The Play
certificate is distinct from the EAS upload certificate and is required for
links and passkeys in Play-distributed builds.

Generate the public files, review them, and commit them with the signing setup:

```bash
pnpm mobile:link-associations
```

The generator refreshes both website files from `linking.config.json`, prints
the exact `PASSKEY_ANDROID_ORIGINS` value required by Convex, and supports
temporary additional fingerprints through the comma-separated
`ANDROID_SHA256_CERT_FINGERPRINTS` environment variable. Persist every trusted
certificate in `linking.config.json` before release so `pnpm release:check` can
verify that the published source matches the signed applications exactly.

Deploy the web app, then verify direct HTTP 200 JSON responses at:

- `https://www.groupi.gg/.well-known/apple-app-site-association`
- `https://www.groupi.gg/.well-known/assetlinks.json`

The Apple association file must include both the universal-link `applinks`
details and a `webcredentials.apps` entry for
`<APPLE_APPLICATION_PREFIX>.com.groupi.mobile`. The latter is required for
native passkey registration and sign-in.

Finally, uninstall/reinstall signed builds so both operating systems fetch the
new associations, and test links from Messages/Mail on physical iOS and Android
devices. Redirected links from `groupi.gg` do not substitute for hosting the
files directly on the claimed `www.groupi.gg` domain.

## Release acceptance

See [Mobile Store Readiness](./mobile-store-readiness.md) for the September 17,
2026 artifact verification, outstanding store blockers, and draft listing copy.
The activation checklist below is historical and does not establish current
store readiness.

### Activation status (verified 2026-09-10)

- The Expo project is linked and its production environment contains the
  canonical public base/auth URLs plus the live production Convex URL.
- The production Convex deployment trusts the EAS project ID, native app ID,
  and current EAS Android signing origin. `E2E_TESTING` is `false`.
- The signed preview, production acceptance, and internal-release workflow
  definitions pass Expo's hosted validator. Existing signed acceptance builds
  have completed successfully for both platforms.
- Both live `www.groupi.gg/.well-known` association endpoints return HTTP 200
  JSON with the direct Apple and Android signing identities.
- The direct EAS Android certificate is published in source. The Google Play
  app-signing fingerprint must be added after Play App Signing exists; it does
  not block direct APK acceptance testing.
- Store automation still needs an App Store Connect API key and app record, a
  Google Play service-account key, the Android FCM V1 service account, and the
  `EXPO_TOKEN` plus `EAS_PROJECT_ID` GitHub secrets. Legal URLs, store listing
  copy, screenshots, and Apple sign-in must be completed before public review;
  they do not block TestFlight or Play internal testing.

Before promotion beyond internal testing, exercise native Google, Discord,
magic-link, and OTP sign-in; invite return; event creation and editing;
availability and RSVP; add-ons; infinite post loading; attachment rollback;
notification receipt/tap/sign-out behavior; camera and media permissions;
offline recovery; and universal links. Repeat push, background delivery,
passkey behavior, and link verification on signed physical iOS and Android
devices because simulator results are not sufficient for these capabilities.
