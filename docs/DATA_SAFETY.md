# Google Play: Data safety answers (Night Express, `io.heseri.night`)

Play Console → Policy → App content → Data safety. Answers for the build as it ships today: ads through AppLovin MAX
(no other mediated networks), attribution through Adjust 5.8.1 (Google advertising ID, Play install referrer),
analytics and error reports through the GameAnalytics JavaScript SDK, no accounts, gems and every real-money purchase
switched off. The privacy policy is https://hopnopteam.github.io/Prototypegame/privacy/ (`site/privacy/index.html`).

Where an answer is a judgement call, the safer (more disclosing) one is chosen: Play rejects under-declaring, never
over-declaring. The vendors' own data-safety pages could not be reached from the build environment; the AppLovin
answers follow its published guidance for the MAX SDK (approximate location, app interactions, app info and
performance, device IDs, shared for advertising, analytics and fraud prevention). Cross-check them against
AppLovin's, Adjust's and GameAnalytics' current data-safety pages when filling the form.

## Overview questions

| Question | Answer |
|---|---|
| Does your app collect or share any of the required user data types? | **Yes** |
| Is all of the user data collected by your app encrypted in transit? | **Yes** (every SDK sends over HTTPS) |
| Which methods of account creation does your app support? | **My app does not allow users to create an account** |
| Do you provide a way for users to request that their data is deleted? (optional without accounts) | **No** (leave as is; the policy explains the in-game choices and the contact) |
| Independent security review (MASA) | **No** |

## Data types: tick these four, nothing else

| Category → type | Collected | Shared | Processed ephemerally | Required or optional | Purposes (collected) | Purposes (shared) |
|---|---|---|---|---|---|---|
| Location → **Approximate location** (from the IP address) | Yes | Yes | No | Required | Analytics; Advertising or marketing; Fraud prevention, security and compliance | Advertising or marketing; Analytics; Fraud prevention, security and compliance |
| App activity → **App interactions** | Yes | Yes | No | Required | Analytics; Advertising or marketing; App functionality | Advertising or marketing; Analytics |
| App info and performance → **Crash logs** | Yes | Yes | No | Required | Analytics; App functionality | Analytics; Fraud prevention, security and compliance |
| App info and performance → **Diagnostics** | Yes | Yes | No | Required | Analytics; App functionality | Analytics; Advertising or marketing; Fraud prevention, security and compliance |
| Device or other IDs → **Device or other IDs** (advertising ID, the SDKs' install IDs) | Yes | Yes | No | Required | Analytics; Advertising or marketing; Fraud prevention, security and compliance | Advertising or marketing; Analytics; Fraud prevention, security and compliance |

"Required" because a player cannot turn the collection off inside the game (consent for personalised ads is
handled by AppLovin's own flow, not by a card in the game; it turns off personalisation, not collection). "Shared" because AppLovin and the ad companies it works with use the data for their
own advertising; Adjust and GameAnalytics act for us as service providers, which Play does not count as sharing.

**Not collected (leave unticked):** Personal info (name, email, user IDs, address, phone, race, religion, sexual
orientation, other), Financial info (while gems are off: see below), Health and fitness, Messages, Photos and videos,
Audio, Files and docs, Calendar, Contacts, Web browsing, Precise location, Installed apps, In-app search history,
Other user-generated content, Other actions, Other app performance data.

## If gems or any real-money purchase is switched on later

Add Financial info → **Purchase history**: collected, not shared, required, purposes App functionality and Analytics
(GameAnalytics business events carry the product and price; Google Play itself handles the payment).

## Related declarations (App content)

- **Ads:** Yes, the app contains ads.
- **Advertising ID:** Yes; uses: Advertising or marketing, Analytics, Fraud prevention, security and compliance.
  (The manifest's `AD_ID` permission comes from the Adjust and AppLovin SDKs.)
- **Target audience:** 13 and over (AppLovin does not serve apps directed at children; no "Designed for Families").
- **Privacy policy:** https://hopnopteam.github.io/Prototypegame/privacy/
