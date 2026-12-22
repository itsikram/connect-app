# Getting from closed testing to production

Google only lets a new personal developer account publish to production after a closed test with
**at least 12 testers who stayed opted in for the last 14 days in a row**. A tester who leaves
before 14 days does not count, and someone who leaves and rejoins starts their 14 days again.
This cannot be shortened. Rules:
https://support.google.com/googleplay/android-developer/answer/14151465

## Where it stands (checked in Play Console, 2026-12-22, about 23:15)

| Item | State |
| --- | --- |
| Closed testing - Alpha | **Active.** 299 (2.4.27), "Available to selected testers", released Dec 22 10:31 PM, 178 countries |
| Testers | Email list "Internal testers": **2 people, 2 opted in**. Feedback URL/email on the track is empty |
| Dashboard, production | "Publish a closed testing release" done. Still open: 12 testers opted in, 14 days with 12 |
| App content | "You're all caught up": 14 declarations done (data safety, target audience, sign in details, foreground services, child safety, full-screen intent, content rating, trader status, advertising ID, health apps, financial features, government apps, ads, privacy policy) |
| Policy status | No issues found (app and account) |
| Store listing | Default listing live |
| Android vitals | No crashes or ANRs |
| Pre-launch report | **None ran** for 299 (Google runs it when its test lab has room). The next bundle upload may get one |
| Internal testing | 299 available, no testers (not needed any more) |
| Publishing overview | Nothing waiting for review |
| Bundle 299 | `scripts/check_play_bundle.py`: 0 problems (target SDK 36, 16 KB pages, 44 allowed permissions) |
| Website pages | privacy-policy, delete-account, child-safety, terms-of-service all answer 200 with full text |

**Only blocker left: 10 more testers, then 14 days.**

Earliest dates: if 12 testers are opted in by **23 December 2026**, the Dashboard allows
"Apply for production" on **6 January 2027**. Google then takes up to about 7 days, so production
around **13 January 2027**. Every day without 12 testers moves this back a day.

## Inviting testers (only the owner can do this)

Get 15 to 20 people, not 12: if one leaves early, the count drops under 12 and the 14 days start
again. They must use their own Android phones and actually use the app now and then.

1. Ask each person for the **Gmail address their Play Store uses**.
2. Play Console > Test and release > Testing > **Closed testing** > Closed testing - Alpha >
   **Manage track** > **Testers** tab.
3. In "Email lists", click the arrow next to **Internal testers**, add the addresses (comma
   between them, or upload a .csv), and save. Editing a list already on the track takes effect
   at once; adding a *new* list to the track is a track change that goes to Publishing overview
   (and restarts any review that is running).
4. Optional, same page: **Feedback URL or email address**: `programmerikramul@gmail.com`, then Save.
5. Send every tester the message below.
6. Check the Dashboard daily: "N testers currently opted-in".

Instead of an email list, a Google Group works too: add the group's address to the track once,
then anyone who joins the group is a tester without touching Play Console again.

### Message for testers

English:

> Hi! I'm putting my app Connect on Google Play and Google needs real people to test it for 14
> days first. Could you help?
> 1. Tell me the Gmail address your phone's Play Store uses.
> 2. After I add you, open https://play.google.com/apps/testing/online.connectbd.app and tap
>    "Become a tester".
> 3. Install it from https://play.google.com/store/apps/details?id=online.connectbd.app
> 4. Sign up or sign in, and use it now and then for two weeks: send messages, make a call, post
>    something, try the AI helper or a game.
> 5. Please don't leave the test or remove the app before 14 days.
> Problems or ideas: write to programmerikramul@gmail.com, or use "Send feedback" on the app's
> Play Store page. If you already have Connect from the website, both can be installed side by side.

বাংলা:

> আসসালামু আলাইকুম! আমার Connect অ্যাপটি Google Play-তে আনতে Google-এর নিয়মে ১৪ দিন আসল
> মানুষ দিয়ে টেস্ট করাতে হবে। আপনি কি সাহায্য করবেন?
> ১. আপনার ফোনের Play Store যে Gmail দিয়ে চলে, সেটি আমাকে পাঠান।
> ২. আমি যোগ করার পর https://play.google.com/apps/testing/online.connectbd.app খুলে
>    "Become a tester" চাপুন।
> ৩. https://play.google.com/store/apps/details?id=online.connectbd.app থেকে অ্যাপটি ইনস্টল করুন।
> ৪. সাইন আপ বা সাইন ইন করে দুই সপ্তাহ মাঝে মাঝে ব্যবহার করুন: মেসেজ, কল, পোস্ট, AI বা গেম।
> ৫. ১৪ দিনের আগে টেস্ট থেকে বের হবেন না, অ্যাপটিও মুছবেন না।
> সমস্যা বা পরামর্শ থাকলে programmerikramul@gmail.com-এ লিখুন, অথবা Play Store-এ অ্যাপের
> পাতায় "Send feedback" দিন। ওয়েবসাইটের Connect থাকলেও এটি পাশাপাশি ইনস্টল হবে।

Keep a note of what testers say: the production form asks for a summary. Play shows their
private feedback under Monitor and improve > Ratings and reviews > **Testing feedback**.

## Applying for production (after 14 days)

The Dashboard button **Apply for production** turns on by itself. The form has three parts. Drafts
below; replace everything in [brackets] with what really happened. Google reads these, so keep
them true.

### About your closed test

- **How easy was it to recruit testers?** Pick honestly.
- **Tester engagement** (did they use all features, did use match production?):
  > [N] testers, friends, family and users of our website version, used Connect for [N] days on
  > their own Android phones ([brands]). They signed up with email or Google, chatted, sent
  > photos and voice notes, made voice and video calls, used the walkie-talkie, posted to the feed
  > and stories, and tried the AI helper, Ludo/chess and the planner. Most time went to chat and
  > calls, as we expect after launch. [Features few people tried, and why.]
- **Summary of feedback and how it was collected**:
  > Collected by email (programmerikramul@gmail.com), a group chat with the testers and Google
  > Play's private testing feedback. Main points: [list]. [What was fixed.]

### About your app

- **Intended audience**:
  > People aged 13 and over, first in Bangladesh: students, young adults and families who want one
  > free app to chat, call and share with friends and relatives, in Bangla or English, also on
  > low-cost phones and slow mobile data; and Bangladeshis abroad keeping in touch with home.
- **How the app provides value**:
  > Connect puts messaging, voice and video calls, a walkie-talkie, posts, stories and videos, and
  > an AI helper that understands Bangla speech into one free app. People control their feed,
  > choose who can contact them, can report and block anyone, lock the app with a fingerprint,
  > and delete their account in Settings at any time.
- **Expected installs in the first year**: [pick a range; it is not shown publicly].

### About production readiness

- **Changes made based on the closed test**:
  > [Fixes from tester feedback, with version numbers.] Before the test we made the Google Play
  > version follow Play policy: updates only through Google Play, no VPN or ad blocker, no
  > windows into other companies' apps, no in-app wallet, no medical measurements; reporting on
  > every post, comment, message and profile; in-app account deletion; published child-safety
  > standards.
- **How you decided it was ready**:
  > Android vitals showed [no] crashes or ANRs during the test, Policy status shows no issues,
  > all App content declarations are approved, and testers could sign up, chat, call and post on
  > [N] different phones. [Pre-launch report result, if one ran.]

## After approval

1. Test and release > **Production** > Create new release, or on the closed track
   **Promote release > Production** (use the newest closed-test build).
2. Countries: all, as on the closed track. Release notes. Next, Save, then send for review in
   Publishing overview.
3. If **Managed publishing** is on, an approved release waits in Publishing overview until you
   press **Publish**.

## Keep working the whole time

- The reviewer account in App content > Sign in details: Google signs in with it again for the
  production review and every update. Sign in with it once yourself to check it still works.
- The Drive folder "Connect - Google Play review videos" (foreground service videos).
- connect-bd.online/privacy-policy, /delete-account, /child-safety, /terms-of-service.
