# Answers for the forms in Play Console

These fit the Google Play version of Connect as built from this repository. Check them again when
a feature or permission is added. Everything is under **Policy and programs > App content** unless it says
otherwise.

## Privacy policy
`https://connect-bd.online/privacy-policy`

## App access
Choose **All or some functionality is restricted**. Add an account for the reviewers:

- Name: `Reviewer account`
- User name and password: of an account made only for this. It must keep working, also for later updates.
- Instructions (Google allows 500 characters):

  > Sign in with the email and password above. No code is sent; no 2-step verification, face login
  > or app lock is on for this account. The tabs Home, Connects, Videos, Message and Menu then work.
  > The account is connected with the official Connect account, so you can open Message to send a
  > message or start a call. To report: open the menu of a post, comment, message or profile and
  > choose Report. To delete the account: Menu > Settings > Account > Delete account.

- Tick "Sign in details in this declaration provide full access to all the features and content".

Google asks for this form before it opens **Target audience**.

Put a few posts and messages in the account. Do not turn on face login or a phone lock for it.

## Ads
**No, my app does not contain ads.**

## Advertising ID
**No.** (The permission is taken out of the bundle.)

## Content rating
Completing the questionnaire accepts IARC's Terms of Service.
Email: your contact address. Category: **Social or communication**. Then:

| Question | Answer |
| --- | --- |
| Can users interact or exchange content? | Yes |
| Can users share their location with others? | No (left out of this version) |
| Does it let people buy digital goods? | No |
| Violence, blood, sexual content, bad language, drugs made by us | No |
| Gambling or simulated gambling | No (Ludo, chess and carrom have no bets) |
| Can users block and report? Is content moderated? | Yes |
| Does it have AI that makes text or pictures? | Yes |

## Target audience
Ages **13-15, 16-17 and 18 and over**. Not under 13. "Could it appeal to children?": **No**.

## Child safety standards
- Published standards: `https://connect-bd.online/child-safety`
- Users can report in the app: Yes
- Follows child safety laws and reports to the authorities: Yes, if you will do so
- Contact: a name and an email address that is read every day

## Data safety
- Collects or shares data: **Yes**. Encrypted in transit: **Yes**.
- Account creation: **user name and password**, and **OAuth** (Google sign-in).
- Account deletion page: `https://connect-bd.online/delete-account`
- Deleting data without the account: **Yes**, `https://connect-bd.online/delete-account`

Choose **Collected**, not Shared, for all of these. Companies that only work for us (hosting, calls,
push, AI) do not count as sharing, and neither does what people send each other.

| Type | Required or optional | Why |
| --- | --- | --- |
| Name, email address, user IDs | Required | App functionality, account management |
| Other personal info (birthday, gender, bio, face login numbers) | Optional | App functionality, account management |
| Health info, fitness info (weight, meals, workouts, sleep) | Optional | App functionality |
| Other in-app messages | Optional | App functionality |
| Photos, videos | Optional | App functionality |
| Voice or sound recordings, music files, other audio | Optional | App functionality |
| Files and docs | Optional | App functionality |
| Calendar events (the planner in the app) | Optional | App functionality |
| App interactions | Required | App functionality, personalisation |
| Other user-generated content (posts, comments, notes, AI chats) | Optional | App functionality |
| Device or other IDs (push token) | Required | App functionality |

Not collected by this version: location, contacts, SMS, call log, payment info, web history,
installed apps.

Notes for the answers above:
- Call recordings (only after the other person agreed in the call) stay on the phone of the person
  who recorded; we never receive them. Captions in a call send the other person's sound to our
  speech service for the length of the call; that is covered by "Voice or sound recordings".
- Connect Share sends files from phone to phone on the same Wi-Fi, or through our server without
  keeping them; that is covered by "Files and docs" and "Photos, videos".
- NFC and the Wi-Fi permissions of Connect Share need no form.

## Health apps
Choose only these three, all under **Health and fitness**:
- **Activity and fitness**
- **Nutrition and weight management**
- **Sleep management** (the fitness dashboard logs hours of sleep against a target)

Nothing under Medical. Medical features need an organisation account, so Recovery, heart rate and
blood pressure are left out.

## Foreground service permissions
Google asks for a sentence, what happens if it is stopped, and a **video link** for each. Record the
screen of a phone, put the video on YouTube as *unlisted*, and paste the link.

| Type | What to write | What the video shows |
| --- | --- | --- |
| Microphone | Keeps the user's voice in a call when they switch to another app or turn the screen off, and sends it in the walkie-talkie only while they hold Talk in its notification. If stopped, the other person no longer hears them. | Start a call, go to the home screen, show the notification, come back, end the call |
| Media playback | Rings for an incoming call, plays the other person's voice in a call or the walkie-talkie, music, videos and spoken messages with the screen off. If stopped, the sound ends. | Play a song in Media Player, go to the home screen, pause from the notification |
| Media projection | Shares the user's screen in a video call after they agree in Android's own dialog. If stopped, the other person no longer sees it. | In a video call tap share screen, accept, switch apps, stop |
| Data sync | Downloads a video or file the user chose to save, and sends or receives the files the user chose in Connect Share. A notification shows while it goes on; for downloads only once the user has left Connect, since the app shows the progress itself. If stopped, the download or transfer fails. | Tap download on a long video, go to the home screen, show the notification until it is done |

## Full-screen intent
**Yes**, main purpose **Making and receiving calls**. The app shows who is calling over the lock screen.

## Other forms
- Trader status: **Yes, my trader status applies to this app**; Terms of Service: `https://connect-bd.online/terms-of-service`
- Government app: **No**
- Financial features: **My app doesn't provide any financial features**
- News app: **No**
