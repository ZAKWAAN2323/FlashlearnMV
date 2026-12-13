# FlashlearnMV

A responsive flashcard **website** for creating decks, studying, practising missed cards, and taking quick quizzes. It works in guest mode and can use Google sign-in with Firebase to sync cards and progress between devices. The site is built with HTML, CSS, and browser JavaScript; it is not a native app. It can be made installable later as a Progressive Web App (PWA).

## Run locally

Because the site uses JavaScript modules, serve the repository over HTTP instead of opening `index.html` directly. For example:

```sh
python3 -m http.server 8000
```

Then open `http://localhost:8000`. Guest mode works without Firebase. Guest data is stored only in that browser; use **Export backup** to save a copy.

## Enable Google sign-in and cloud sync

1. Create a project in the [Firebase Console](https://console.firebase.google.com/).
2. Register a **Web app** in Project settings and copy its web configuration.
3. Replace the placeholder values in `firebase-config.js` with the Firebase web app config.
4. In **Authentication → Sign-in method**, enable **Google** and choose a support email.
5. In **Authentication → Settings → Authorized domains**, add your website's domain. For local testing, add `localhost` if it is not already listed.
6. Create a **Cloud Firestore** database.
7. Publish the contents of `firestore.rules` in **Firestore Database → Rules**.
8. Serve the site over `http://localhost` for development or HTTPS in production, then reload it.

The Firebase web config is intended to be included in a website. It is not a password or service-account key. **Do not put a service-account JSON file or private credentials in this repository.** The Firestore rules ensure a signed-in student can access only documents under their own Firebase user ID. Never launch with permissive test rules.

When a student first signs in, guest cards from that browser are copied to their account only if the account has no cards yet. Existing cloud cards are not overwritten. New cards, subject folders, quiz score, and review progress are saved to Firestore. This version stores a student's flashcards as individual documents, avoiding a single growing data document.

## Publish as a website

This is a static website and can be hosted on GitHub Pages or another static HTTPS host. In GitHub, enable Pages for the branch containing these files, or merge the branch into the branch Pages uses. Add the published domain to Firebase Authentication's authorized domains. No payment system is included.

## Make it installable later

The current site is a regular responsive website. A later PWA step can add a web app manifest, icons, and a service worker for install prompts and offline caching without changing the Firebase account model.
