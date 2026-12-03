# Lucas's Dashboard

## Mac app

A native Mac version lives in `electron/`. It works exactly like the website, but keeps all data on your Mac
as plain JSON files in a folder (default `~/Crupids Dashboard`), like an Obsidian vault. No account, no Supabase.

- **Download:** latest `.dmg` from [Releases](https://github.com/lucashooper/crupids-dashboard/releases/latest)
  (`arm64` for Apple Silicon, `x64` for Intel). Open it and drag the app into Applications.
- **First launch:** the app isn't signed with an Apple Developer ID yet, so macOS blocks it once. Open
  System Settings → Privacy & Security, scroll down and click **Open Anyway**.
- **Your data:** Settings → Mac app → *Show in Finder* / *Change folder…*. One file per day of tasks
  (`goals/2026-12-01.json`), per reflection, plus `habits_v1.json`, `learning_log_v1.json` and settings.
  Edit files while the app is closed, or press ⌘R to re-read the folder.
- **Moving data from the website:** on the website open Settings → Backup → Export, then in the app
  Settings → Backup → Import.
- **Updates:** the app checks GitHub Releases on launch and every 6 hours, and *Crupids Dashboard → Check for Updates…*
  does it on demand. It downloads the new version, swaps it in place and restarts. Data is untouched.

### Shipping a new version

1. Bump `"version"` in `package.json` (e.g. `1.0.0` → `1.0.1`).
2. Merge to `main`. The **Mac app** GitHub Action builds on macOS and publishes release `v1.0.1`.
3. Every installed app offers the update.

Pushes to other branches publish a `preview` pre-release for testing (not offered as an update).

Run locally: `npm run app` (dev window) or `npm run app:dist` (builds `.dmg`/`.zip` into `release/`, macOS only).

A beautiful, customizable personal productivity dashboard with goal tracking, time management, and streak tracking.

## Features

### 🎨 Customization
- **Editable Dashboard Title**: Click the title to rename it to anything you want (e.g., "Lucas's Dashboard")
- **Profile Picture**: Upload your profile picture in the top right corner
- **Custom Wake/Sleep Times**: Set your own schedule in settings (click the ⚙️ icon)

### ⏰ Time Management
- **Interactive Day Ring**: Click the center circle to start your day and begin tracking time
- **Custom Schedule**: Configure your wake and sleep times to match your routine
- **Visual Progress**: Ring changes color throughout the day showing your progress

### ✅ Task Management
- **Today's Tasks**: Manage your daily goals with checkboxes
- **Plan Tomorrow**: Queue tasks for tomorrow while you're still thinking about them
- **Drag to Tomorrow**: Drag tasks from today directly to tomorrow's list
- **Reorder Tasks**: Drag tasks within lists to reorder them

### 🎯 Priority System
Simple, clean priority indicators (click the colored dot next to any task):
- 🔴 **Red**: High priority (P1)
- 🟠 **Orange**: Medium priority (P2)
- 🟢 **Green**: Low priority (P3)
- ⚪ **White**: No priority

### 📊 Statistics & Tracking
- **Streak Tracking**: Maintain your daily completion streak
- **Total Completed Tasks**: Lifetime count of all tasks you've finished
- **Days Tracked**: How many days you've used the dashboard
- **Best Streak**: Your longest streak ever
- **Persistent Storage**: All data saved locally - survives page refresh

### 🪄 AI Polish
- Add Anthropic API key to use AI to polish your task descriptions
- Converts rough notes into clear, actionable items

## Getting Started

### Local Development

```bash
npm install
npm run dev
```

Visit `http://localhost:5173/dashboard.html`

The app runs in **local-only mode** by default: no login, everything is saved in your browser's localStorage. To turn Supabase login and cloud sync back on, set `VITE_LOCAL_ONLY=false` (in `.env` or your Netlify environment variables) and rebuild.

### Build for Production

```bash
npm run build
```

The built files will be in the `dist/` folder.

## Deployment to Netlify

### Settings

If the repository root is the project folder:
- **Build command**: `npm run build`
- **Publish directory**: `dist`

If the project is in a subdirectory:
- **Base directory**: `crupids-dashboard`
- **Build command**: `npm run build`
- **Publish directory**: `dist`

### Why It Works Now

The `netlify.toml` and `public/_redirects` files ensure:
1. The build command runs correctly
2. The site root (`/`) redirects to `/dashboard.html`
3. Netlify serves the right files from the `dist` folder

## How It Works

### Data Persistence

All data is stored in **localStorage** in your browser:
- ✅ Works offline
- ✅ No server required
- ✅ Instant sync
- ✅ Free
- ✅ Private to your device

Data includes:
- Tasks and completion status
- Priority levels
- Streak information
- Profile picture
- Custom settings (wake/sleep times, dashboard title)
- Daily start times

### Task Lifecycle

1. **Add tasks** for today or tomorrow
2. **Set priorities** by clicking the colored dot
3. **Reorder** by dragging
4. **Move to tomorrow** by dragging to the tomorrow card
5. **Complete** by checking the box
6. **Automatic rollover**: Incomplete tasks from previous days roll forward
7. **Streak calculation**: Complete all tasks to maintain your streak

### Day Management

The dashboard tracks each day independently:
- Click the center ring to **start your day**
- Day state persists even if you refresh
- New days automatically rollover incomplete tasks
- Wake/sleep times control the ring's progress visualization

## Tips

- **Start each day** by clicking the ring - this initializes tracking
- **Set priorities** as you add tasks to stay focused
- **Use drag-and-drop** to quickly reorganize or defer tasks
- **Check settings** to view your stats and adjust your schedule
- **Upload a profile picture** to personalize your dashboard
- Tasks automatically save when you make changes

## Technical Stack

- Pure HTML/CSS/JavaScript (no frameworks)
- Vite for building
- localStorage for data persistence
- Modern CSS with backdrop filters and animations

## Browser Support

Works in all modern browsers that support:
- localStorage
- CSS backdrop-filter
- Drag and drop API
- ES6+ JavaScript

## License

Personal use - customize as you like!
