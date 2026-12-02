# 2K Trainer

The 16-week rowing planner runs as a static site on GitHub Pages. It uses Firebase Email/Password sign-in and stores plan settings, workouts, and completed lifts in Cloud Firestore.

## Deploy

1. In Firebase project `k-trainer-3373e`, enable Email/Password, create a user under **Authentication → Users**, and create the default Firestore database. Add `tristan-sdf.github.io` under **Authentication → Settings → Authorized domains** for auth email flows that use a continue URL.
2. Publish the contents of [firestore.rules](firestore.rules) from the Firestore **Rules** tab, or run `firebase login` and `firebase deploy --only firestore:rules --project k-trainer-3373e` with the Firebase CLI.
3. In the GitHub repository, select **Settings → Pages → Build and deployment → GitHub Actions**. Push the site and [.github/workflows/pages.yml](.github/workflows/pages.yml) to `main`. The workflow publishes `dist/` to [the project site](https://tristan-sdf.github.io/2k_Trainer/).
4. Sign in and save your goal and start date in **Plan settings**. Check that a workout and a completed lift appear in a second signed-in browser session. Check that signed-out requests and another account are denied access to the first account's records.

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

Sign in to the new site and choose **Import browser backup** at the bottom of the planner. Import adds missing records and preserves records already in your account. Import before saving **Plan settings** if you want to bring over the old goal and start date.
