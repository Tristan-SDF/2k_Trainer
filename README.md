# 2K Trainer

The 16-week rowing planner runs as a static site on GitHub Pages. It uses Firebase Email/Password sign-in and stores plan settings, workouts, and completed lifts in Cloud Firestore.

## Deploy

1. In Firebase project `k-trainer-3373e`, enable Email/Password and create the default Firestore database. Users can create an account from the sign-in page. Add `tristan-sdf.github.io` under **Authentication → Settings → Authorized domains** for auth email flows that use a continue URL.
2. Publish the contents of [firestore.rules](firestore.rules) from the Firestore **Rules** tab, or run `firebase login` and `firebase deploy --only firestore:rules --project k-trainer-3373e` with the Firebase CLI.
3. In the GitHub repository, open **Settings → Secrets and variables → Actions → New repository secret**. Name it `FIREBASE_ENV` and paste the complete contents of your local `.env` as its value.
4. In the GitHub repository, select **Settings → Pages → Build and deployment → GitHub Actions**. Push the site and [.github/workflows/pages.yml](.github/workflows/pages.yml) to `main`. The workflow generates the browser config and publishes `dist/` to [the project site](https://tristan-sdf.github.io/2k_Trainer/).
5. Sign in with a new account and create a training plan using your 2K goal and start date. Check that the goal and training paces appear in the planner and that a workout and a completed lift appear in a second signed-in browser session. Check that signed-out requests and another account are denied access to the first account's records.

## Run locally

Copy [.env.example](.env.example) to `.env` if you don't already have one. Fill in the Firebase Web app config, then run `node scripts/build-firebase-config.mjs` with Node.js 24 and serve `dist/` over HTTP. Regenerate after editing `.env`.

Git ignores `.env` and the generated browser config. Visitors can read the generated Firebase Web identifiers from the deployed site. Firestore access is controlled by Authentication and Security Rules. Keep service-account keys and other private credentials out of this configuration.

## Import workouts from the old site

On the old site, in the browser that holds your data, run this in the browser developer console to download your local plan. The backup contains your training history.

```js
{
  const data = localStorage.getItem('erg-2k-planner-v1');
  if (data === null) throw new Error('No saved plan in this browser.');
  const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = '2k-trainer-backup.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
```

Sign in to the new site and choose **Import browser backup** on the first-run goal screen or at the bottom of the planner. Import on the goal screen to bring over the old goal and start date. Import adds missing records and preserves records already in your account.
