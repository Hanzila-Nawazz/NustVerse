/** One numbered picture on a docs page. `shot` names a file in assets/docs and an entry in shots.json. */
export type DocsScreen = { shot: string; title: string; text?: string };

export type DocsPage = {
  slug: string;
  title: string;
  /** One sentence for the docs home page, search results and link previews. */
  description: string;
  intro: string[];
  tasks: { title: string; steps: string[]; note?: string }[];
  screens: DocsScreen[];
  /** Explanations that start with one of these and are on none of the pictures are listed at the end. */
  rest?: string[];
  /** Heading and first line of that list, when the usual ones do not fit. */
  restHead?: [title: string, text: string];
};

export type DocsGroup = { title: string; text: string; pages: DocsPage[] };

const start: DocsPage[] = [
  {
    slug: "getting-started",
    title: "What NustVerse is",
    description: "An archive of NUST past papers, notes, lab manuals and slides, sorted by course and term and checked by moderators.",
    intro: [
      "NustVerse keeps course material from earlier batches in one place. Students upload it, moderators check it, and everyone with a NUST email can search and download it.",
      "Without an account you can read the home page, the list of schools and this documentation. Files, uploads and profiles need a sign-in.",
    ],
    tasks: [
      { title: "Get your first file", steps: ["Create an account with your NUST email and open the link we send you.", "Complete your profile with your campus, school and programme.", "Open Browse, type a course code and download a file."] },
      { title: "Share your first file", steps: ["Open Upload and pick the course.", "Add your files and confirm that you may share them.", "Follow the review on your dashboard. A moderator decides before anyone else sees the file."] },
    ],
    screens: [
      { shot: "home", title: "Home page", text: "What a visitor sees before signing in." },
      { shot: "header-out", title: "Top bar before you sign in" },
    ],
    rest: ["landing."],
  },
  {
    slug: "account",
    title: "Create an account and sign in",
    description: "Register with an official NUST email, choose a password from the emailed link, or sign in with your NUST Microsoft account.",
    intro: [
      "Accounts are for people with an official NUST email address. You never type a password when you register: we email you a link, and you choose the password when you open it.",
      "NustVerse stays open in one browser at a time. Signing in somewhere else ends the earlier session.",
    ],
    tasks: [
      { title: "Create an account", steps: ["Open Sign in and choose Create account.", "Enter your name as it is on your CMS, and your NUST email.", "Open the link in your inbox and choose a password.", "Sign in and complete your profile."], note: "The link works for 24 hours. Ask for a new one if it has expired." },
      { title: "Sign in with Microsoft", steps: ["Press Sign in with Microsoft.", "Choose your NUST account on the Microsoft page.", "You come back to NustVerse signed in."] },
      { title: "Choose a new password", steps: ["Press Forgot password on the sign-in page.", "Enter your NUST email and send the link.", "Open the newest email and type the new password twice."] },
    ],
    screens: [
      { shot: "sign-in", title: "Sign in" },
      { shot: "create-account", title: "Create account" },
      { shot: "forgot-password", title: "Forgot password" },
    ],
    rest: ["auth."],
  },
  {
    slug: "top-bar",
    title: "The top bar and focus mode",
    description: "Move around NustVerse, search from any page, read notifications, and turn on focus mode to have every part of a page explained.",
    intro: [
      "The top bar is on every page. It shows only the links your account may use, so Review and Admin appear for staff and Upload for people who may upload.",
      "Focus mode explains the site while you use it. Turn it on with the round target button, then point at a card, a button or a value to read what it is for. On a phone, tap it. It uses the same descriptions as this documentation.",
    ],
    tasks: [
      { title: "Use focus mode", steps: ["Press the target button in the top bar.", "Point at anything on the page. On a phone, tap it: the first tap explains it and a second tap uses it.", "Press the button again, or the Escape key, to turn it off. On a phone you can also press Turn off below the text."], note: "Links and buttons keep working while it is on, and it stays on when you open another page." },
      { title: "Search from any page", steps: ["Type a course code, a title or an instructor in the search box.", "Press Enter. The results open in Browse, where you can add filters."] },
    ],
    screens: [
      { shot: "header", title: "Top bar" },
      { shot: "account-menu", title: "Account menu" },
      { shot: "bell", title: "Latest notifications" },
    ],
    rest: ["header.", "nav./", "focus.", "footer.", "docs."],
  },
];

const find: DocsPage[] = [
  {
    slug: "schools",
    title: "Schools and campuses",
    description: "Every NUST campus and school, with the number of courses and a few course codes for each.",
    intro: ["The Schools page is the way in when you know the school but not the course code. It lists every campus with its schools, and it is open to everyone."],
    tasks: [{ title: "Open the files of one school", steps: ["Find your campus and pick the school.", "Sign in if you are asked to.", "Browse opens with that school already chosen. Pick a course to narrow the list."] }],
    screens: [{ shot: "schools", title: "The school list" }],
  },
  {
    slug: "dashboard",
    title: "Dashboard",
    description: "New files in the courses you follow, the status of your uploads, and your own activity for the week.",
    intro: [
      "The dashboard opens after you sign in. It answers two questions: what is new in my courses, and where are my uploads.",
      "It fills up once you follow courses. A course page has a Follow button, and new files in followed courses show here by day.",
    ],
    tasks: [
      { title: "See what is new this week", steps: ["Pick a day in the week strip to list what was published on it.", "Use the arrows to look at earlier weeks.", "Select a file to read about it and download it."] },
      { title: "Check on an upload", steps: ["Find it under Your uploads.", "Select the row to see which check it has reached.", "If changes were requested, read the reason and edit the upload."] },
    ],
    screens: [
      { shot: "dashboard", title: "Top of the dashboard" },
      { shot: "dashboard-activity", title: "Your week in figures" },
    ],
    rest: ["dashboard."],
  },
  {
    slug: "browse",
    title: "Browse and search",
    description: "Search NUST past papers, notes and lab manuals by course code, title or instructor, and narrow the list with filters.",
    intro: [
      "Browse is the archive. Every file in it belongs to a course and was checked before it appeared. You need to be signed in with your NUST email.",
      "The search and the filters work together, and the page address keeps both. Copy the address to share the exact list you are looking at.",
    ],
    tasks: [
      { title: "Find files for a course", steps: ["Type the course code, for example SE-315.", "Pick the course from the suggestions, or press Search.", "Choose a term or a material type if the list is long."], note: "Small letters work, and you can leave out the dash." },
      { title: "Find files without a course code", steps: ["Choose a campus, then a school. The Course box opens once a school is chosen.", "Type part of the course title in the Course box and pick it.", "Open More filters to pick a programme, an instructor or a file format."] },
      { title: "Keep or download a file", steps: ["Select the title to read the description and see every file in the upload.", "Press Download to save it. A link upload shows Open link in its place.", "Press the bookmark to find it again under Profile, Bookmarks."] },
    ],
    screens: [
      { shot: "browse", title: "Search results", text: "A search for SE-315 with three files." },
      { shot: "browse-filters", title: "All filters open", text: "The same page with a school chosen and More filters open." },
    ],
    rest: ["browse.", "combo.", "pager."],
  },
  {
    slug: "file",
    title: "File details",
    description: "Read about a file before you download it, preview PDFs and images, and report a file that is wrong.",
    intro: [
      "Selecting a title anywhere on the site opens the file's details over the page. You see who shared it, which course and term it belongs to, and every file in the upload.",
      "Every file passed a malware scan before it was published. The long code next to a file identifies its exact contents.",
    ],
    tasks: [
      { title: "Preview before you download", steps: ["Open the file's details.", "Choose a PDF or an image under Preview.", "Press Download if you want your own copy."] },
      { title: "Report a problem", steps: ["Open the file's details and find Report an issue at the bottom.", "Choose the main problem. Other needs a short explanation.", "Send the report. A moderator looks at the file."], note: "You can report a file once. Enough reports from different students can hide it until a moderator has looked." },
    ],
    screens: [
      { shot: "file", title: "File details" },
      { shot: "file-report", title: "Report a file" },
    ],
    rest: ["drawer."],
  },
  {
    slug: "course",
    title: "Course page",
    description: "All published files of one course, grouped by term and type, with the instructors who taught it.",
    intro: ["A course page gathers everything the archive has for one course. Files are grouped by term, newest first, and then by type. Open it from a course code in any list."],
    tasks: [
      { title: "Follow a course", steps: ["Open the course page.", "Press Follow. The button changes to Following.", "New files in the course now show on your dashboard."] },
      { title: "Find files from one term", steps: ["Use the term links at the top when the course has more than one.", "Look at the list of terms to see who taught the course and when."] },
    ],
    screens: [{ shot: "course", title: "Course page", text: "SE-315 with its files and terms." }],
    rest: ["course."],
  },
  {
    slug: "public-profile",
    title: "Public profiles",
    description: "What other students see about an uploader: name, academic details, published files and helpful votes.",
    intro: ["Select an uploader's name to see their public profile. It lists the files they published. Section and residence show only if the student chose to share them in Settings."],
    tasks: [{ title: "Check your own public profile", steps: ["Open Profile and choose View public profile.", "Change what is shown in Settings, under Privacy."] }],
    screens: [{ shot: "public-profile", title: "A student's public profile" }],
    rest: ["public."],
  },
];

const share: DocsPage[] = [
  {
    slug: "upload",
    title: "Upload files",
    description: "Share past papers, notes and other course material: pick the course, add files or a link, and send it for review.",
    intro: [
      "Upload sends your material to the moderators of the course. Nobody else can see it until one of them publishes it.",
      "An upload can hold several files, or a public link to material on another website. The form shows the accepted types, the size limit and how many uploads you have left today.",
    ],
    tasks: [
      { title: "Send an upload", steps: ["Search for the course by code or title.", "Choose the material type, the term and the instructor. Pick I don't know if you are unsure.", "Check the suggested title and add a short description.", "Add your files, or switch to a link.", "Confirm that you may share the material and submit it."] },
      { title: "Ask for a missing course or instructor", steps: ["Open the request form at the bottom of the page.", "Choose Course or Instructor and type the full name.", "Send it and follow it under Profile, Requests."], note: "You can upload without naming an instructor and add the request afterwards." },
      { title: "What not to upload", steps: ["Live exam papers, or material you have no permission to share.", "Abusive text or nudity. The automatic check holds such files for a moderator.", "Private links and Drive folders. Other students cannot open them."] },
    ],
    screens: [
      { shot: "upload", title: "Course and type" },
      { shot: "upload-file", title: "Title, tags and files" },
      { shot: "upload-request", title: "Request a missing course or instructor" },
    ],
    rest: ["contribute.", "request."],
  },
  {
    slug: "upload-status",
    title: "Upload status and content check",
    description: "The checks an upload goes through, what each status means, and what to do when a file is on hold or needs changes.",
    intro: [
      "Every upload goes through five steps: quarantine, a malware scan, a content check, review by a moderator, and publication. The status shows which one it has reached and updates by itself.",
      "On hold, not published means the automatic check found something in the text or the images. The tools do not reject a file. A moderator opens it and decides.",
    ],
    tasks: [
      { title: "Follow an upload", steps: ["Open Profile, My uploads.", "Press View status on the upload.", "Read the step that is marked. A reviewer's reason is shown beside the status."] },
      { title: "Fix an upload that needs changes", steps: ["Read the reason under the upload.", "Press Edit, correct what the reviewer described, and resubmit.", "Your earlier files stay unless you choose new ones."] },
    ],
    screens: [{ shot: "upload-status", title: "An upload with its status open" }],
    rest: ["tracker."],
  },
];

const own: DocsPage[] = [
  {
    slug: "profile",
    title: "Profile and your library",
    description: "Your academic details, and your bookmarks, uploads, requests and followed courses in one place.",
    intro: [
      "Your profile holds the details other parts of the site rely on. Your school and programme decide which courses you see first. Uploads, bookmarks and helpful votes unlock once it is complete.",
      "Under the form is your library, with a tab each for bookmarks, uploads, requests and followed courses.",
    ],
    tasks: [
      { title: "Complete your profile", steps: ["Enter your full name and your admission year.", "Choose your campus, school and programme.", "Press Save profile."], note: "The admission year is locked after you save it. To correct it, send a request to an administrator." },
      { title: "Delete a draft", steps: ["Open My uploads and find the draft.", "Press Delete draft and confirm. The draft and its files are removed."], note: "Only drafts can be deleted, not uploads that were already sent." },
    ],
    screens: [
      { shot: "profile", title: "Your details" },
      { shot: "profile-bookmarks", title: "Bookmarks" },
      { shot: "profile-uploads", title: "My uploads" },
      { shot: "profile-requests", title: "Requests" },
    ],
    rest: ["profile."],
  },
  {
    slug: "settings",
    title: "Settings",
    description: "Choose which emails you receive, what your public profile shows, and change your password or school.",
    intro: ["Settings are saved as soon as you change them. Messages about your uploads always stay in your notifications, even with emails switched off."],
    tasks: [
      { title: "Change your password", steps: ["Open Settings, Account.", "Press Change password. We email you a link.", "Open the link and choose the new password."], note: "Nothing changes until you open the link." },
      { title: "Ask for a different school", steps: ["Open Settings, School. The form is there when your email address locks your school.", "Choose the school and say why you need it.", "An administrator decides. Follow it under Profile, Requests."] },
    ],
    screens: [
      { shot: "settings", title: "Notifications and privacy" },
      { shot: "settings-account", title: "Account, school and uploads" },
    ],
    rest: ["settings.", "schoolChange."],
  },
  {
    slug: "notifications",
    title: "Notifications",
    description: "Review decisions on your uploads and new files in the courses you follow, grouped by day.",
    intro: ["Notifications tell you when a moderator decided on one of your uploads, when a request was answered, and when a course you follow has new files. The bell in the top bar shows the newest ones."],
    tasks: [{ title: "Clear your inbox", steps: ["Select a message to open what it is about. That also marks it as read.", "Use the filters to see only unread messages, uploads or courses.", "Press Mark all as read when you are done."] }],
    screens: [{ shot: "notifications", title: "The inbox" }],
    rest: ["inbox."],
  },
];

const review: DocsPage[] = [
  {
    slug: "review-queue",
    title: "Review queue",
    description: "For moderators: the uploads waiting for a decision, oldest first, with the ones the automatic check flagged.",
    intro: [
      "The review area is for moderators and administrators. A moderator sees the uploads of the programmes they were given, and nobody can decide on their own upload.",
      "Uploads that wait too long move to the administrators. The waiting time is a setting.",
    ],
    tasks: [{ title: "Work through the queue", steps: ["Open Review. The oldest upload is at the top.", "Choose the flagged view to see only uploads the automatic check held.", "Open an upload to read it and decide."] }],
    screens: [{ shot: "review-queue", title: "Resource queue" }],
    rest: ["review.nav.", "review.queue", "review.col-", "review.own", "review.status", "review.escalated", "review.flagged", "review.programme", "staff."],
  },
  {
    slug: "review-file",
    title: "Review an upload",
    description: "For moderators: check the details, the scan and content results, and publish, return or reject an upload.",
    intro: [
      "The review page has everything needed for a decision: what the uploader entered, the automatic checks, the files, earlier decisions and reports.",
      "The content check gives a score for abusive language and one for nudity, with the limit beside it. A flagged upload can still be fine, so open the file before you decide.",
    ],
    tasks: [
      { title: "Decide on an upload", steps: ["Compare the course, term and type with the files.", "Read the content check and look at similar resources.", "Load the preview to see the file itself.", "Approve it, request changes, or reject it. The last two need a reason, which the uploader reads."], note: "A flagged upload can only be approved or rejected." },
      { title: "Take a published file off the site", steps: ["Open the resource from Reports or from a link.", "Choose Hide or Archive and give a reason.", "An administrator can restore it, or remove it for good."] },
    ],
    screens: [
      { shot: "review-file", title: "Details and checks" },
      { shot: "review-decision", title: "Files, history and decision" },
    ],
    rest: ["review.res-", "review.back", "review.check", "review.dup", "review.file", "review.antivirus", "review.extracted", "review.hist", "review.decision", "review.remove", "review.report-category"],
  },
  {
    slug: "catalogue-requests",
    title: "Catalogue requests",
    description: "For moderators and administrators: requests from students for a missing course, instructor, term or resource type.",
    intro: ["Students ask for entries that are missing from the lists. A moderator checks another student's request and sends it on. An administrator approves or rejects it."],
    tasks: [
      { title: "Check a request as a moderator", steps: ["Open the request and read the details.", "Make sure the entry does not exist under another name.", "Send it to an administrator."] },
      { title: "Decide as an administrator", steps: ["Add the entry as new, or pick the one that already exists.", "Correct the name or the code if needed.", "Approve it, or reject it with a reason. The student is told."] },
    ],
    screens: [
      { shot: "review-catalogue", title: "List of requests" },
      { shot: "review-request", title: "One request" },
    ],
    rest: ["review.cat"],
  },
  {
    slug: "reports",
    title: "Reports",
    description: "For moderators: published files that students reported, with the most reported first.",
    intro: ["Students can report a file that is wrong, broken, copied or harmful. Enough reports from different students can hide a file by itself, if that setting is on. A moderator settles the rest here."],
    tasks: [{ title: "Settle a report", steps: ["Open the resource and read what each student wrote.", "If the report is right, hide or archive the resource.", "If the resource is fine, dismiss the reports with a reason."] }],
    screens: [{ shot: "review-reports", title: "Reported resources" }],
    rest: ["review.rep", "review.hidden-link"],
  },
  {
    slug: "flagged-accounts",
    title: "Flagged accounts",
    description: "For moderators: students whose uploads were held or reported too often, and how to ask for a suspension.",
    intro: [
      "An account is flagged when too many of its uploads were held by the content check, or when too many different students reported it. Administrators set both limits and the number of days that count.",
      "Being flagged changes nothing for the student. A moderator looks at the uploads and can ask for a suspension. Only an administrator can suspend.",
    ],
    tasks: [{ title: "Ask for a suspension", steps: ["Open the account and look at each upload that counts.", "If it is deliberate misuse, write the reason.", "Press Ask for suspension. An administrator decides."], note: "An upload stops counting when a reviewer publishes it, and a report when a reviewer dismisses it." }],
    screens: [
      { shot: "flagged-accounts", title: "Accounts over a limit" },
      { shot: "flagged-account", title: "One flagged account" },
    ],
    rest: ["accounts."],
  },
];

const admin: DocsPage[] = [
  {
    slug: "administration",
    title: "Administration overview",
    description: "For administrators: open work, people and content figures, and the way into every administration section.",
    intro: ["The overview shows what needs attention first, then the main figures, then a tile for every section. People with a custom role see only the sections that role allows."],
    tasks: [{ title: "Start your day", steps: ["Look at the attention list. A grey zero means there is nothing to do.", "Open a row to go straight to that work."] }],
    screens: [{ shot: "admin", title: "Overview" }],
    rest: ["admin.group.", "admin.section", "admin.no-section", "admin.overview", "admin.attention", "admin.people", "admin.content"],
  },
  {
    slug: "catalogue",
    title: "Course catalogue",
    description: "For administrators: campuses, schools, programmes, courses, offerings, instructors, terms, tags, resource types and email domains.",
    intro: [
      "The catalogue is the set of lists that students pick from. Search, filters and uploads all depend on it, so a wrong entry here shows up everywhere.",
      "Entries are switched off rather than deleted, so nothing that refers to them breaks. Every change needs a reason and is written to the audit log.",
    ],
    tasks: [
      { title: "Add an entry", steps: ["Open its list and press the Add button.", "Fill in the form and give a reason.", "Save it. Students can pick it at once."] },
      { title: "Change an entry", steps: ["Press Edit on the row.", "Change the fields and save with a reason."], note: "If another administrator saved the same entry while your form was open, your save is refused. Open it again to see the new values." },
      { title: "Join two offerings", steps: ["Open Course offerings and press Merge on the one to remove.", "Pick the offering that should stay.", "Confirm. The resources move and the first offering is gone."], note: "There is no button to undo a merge." },
    ],
    screens: [
      { shot: "admin-courses", title: "Courses", text: "Every course with its code and school. Open the links of a course to add other names and the programmes that take it." },
      { shot: "admin-course-edit", title: "Edit a course", text: "The form that opens from Edit. Every list has one like it." },
      { shot: "admin-campuses", title: "Campuses", text: "The places NUST teaches at. A school belongs to one campus." },
      { shot: "admin-schools", title: "Schools", text: "Schools with their short names. The filter shows one campus at a time." },
      { shot: "admin-programmes", title: "Programmes", text: "Degrees, the school that runs them and how many years they take." },
      { shot: "admin-offerings", title: "Course offerings", text: "One offering is a course in one term with one instructor. Uploads are filed under it." },
      { shot: "admin-instructors", title: "Instructors", text: "The teachers students can pick. Their links say which courses and schools they belong to." },
      { shot: "admin-terms", title: "Terms", text: "The semesters students can pick, newest first." },
      { shot: "admin-tags", title: "Tags", text: "Short labels that students add to an upload." },
      { shot: "admin-types", title: "Resource types", text: "Kinds of material, such as Past Paper or Lab Manual." },
      { shot: "admin-domains", title: "Email domains", text: "Email endings that may register. A domain tied to a school sets the school of the account." },
    ],
    rest: ["admin.cat-", "admin.field.", "admin.link", "admin.alias"],
  },
  {
    slug: "users",
    title: "Users",
    description: "For administrators: find a person, give or take away roles, set a moderator's programmes, or suspend an account.",
    intro: ["Every account is in this list. Open a person to see their details and change what they may do. Each change needs a reason and takes effect at once."],
    tasks: [
      { title: "Make someone a moderator", steps: ["Find the person and open them.", "Tick Moderator and save the roles.", "Add a scope for each programme and admission year they should cover, and save the scopes."], note: "A moderator without a scope has nothing to review." },
      { title: "Suspend an account", steps: ["Open the person and choose to suspend them.", "Write the reason and confirm.", "They are signed out and cannot use the site until someone lifts the suspension."] },
    ],
    screens: [
      { shot: "admin-users", title: "List of users" },
      { shot: "admin-user", title: "One user" },
    ],
    rest: ["admin.user", "admin.scope"],
  },
  {
    slug: "roles",
    title: "Roles and permissions",
    description: "For administrators: the built-in roles, and custom roles that allow viewing, editing or removing in each area.",
    intro: ["A role is a set of permissions. Student, moderator and administrator are built in and fixed. A custom role gives exactly the areas and actions you tick, and a person can hold several roles."],
    tasks: [{ title: "Create a custom role", steps: ["Press the button to add a role and name it.", "Tick what it may view, edit and remove in each area.", "Save it with a reason, then give it to people under Users."], note: "A role cannot be deleted while someone still holds it." }],
    screens: [
      { shot: "admin-roles", title: "All roles" },
      { shot: "admin-role", title: "Permissions of one role" },
    ],
    rest: ["admin.role", "admin.perm."],
  },
  {
    slug: "support-requests",
    title: "Support requests",
    description: "For administrators: requests that only staff can settle, such as an admission year correction or a school change.",
    intro: ["Students send these when something is locked on their account. Approving a request makes the change, and the student can read your reason under Profile, Requests."],
    tasks: [{ title: "Answer a request", steps: ["Open the oldest waiting request.", "Check the details against the student's email and school.", "Approve or reject it with a reason. A request can be decided only once."] }],
    screens: [
      { shot: "admin-support", title: "List of requests" },
      { shot: "admin-support-request", title: "One request" },
    ],
    rest: ["admin.support"],
  },
  {
    slug: "suspension-requests",
    title: "Suspension requests",
    description: "For administrators: requests from moderators to suspend an account that misuses the archive.",
    intro: ["A moderator asks for a suspension from Flagged accounts. An administrator looks at the uploads and decides. You cannot decide on a request about yourself."],
    tasks: [{ title: "Decide on a request", steps: ["Open the request and follow the link to the uploads behind it.", "Suspend the account, or reject the request to keep it active.", "Write the reason and confirm."], note: "Either decision starts the count of held uploads and reports again from zero." }],
    screens: [
      { shot: "admin-suspensions", title: "List of requests" },
      { shot: "admin-suspension", title: "One request" },
    ],
    rest: ["suspensions."],
  },
  {
    slug: "hidden-files",
    title: "Escalated and hidden files",
    description: "For administrators: uploads that waited too long for a moderator, and files that were taken off the site.",
    intro: ["Two lists hold the moderation work that reached the administrators. Escalated moderation has uploads that passed the waiting limit. Hidden and archived has files that students cannot see any more."],
    tasks: [{ title: "Restore or remove a hidden file", steps: ["Open the file from the list.", "Choose to restore it, and it is published again.", "Or remove it for good, with a reason. That cannot be undone."] }],
    screens: [
      { shot: "admin-escalated", title: "Escalated moderation" },
      { shot: "admin-hidden", title: "Hidden and archived" },
    ],
    rest: ["admin.hidden"],
  },
  {
    slug: "runtime-settings",
    title: "Runtime settings",
    description: "For administrators: every limit and switch of the platform, what it does and how to change it.",
    intro: ["These settings apply at once, without a new release. Each one shows its present value and its default. Every change needs a reason and is written to the audit log."],
    tasks: [{ title: "Change a setting", steps: ["Find the setting in its group and press Edit.", "Type the new value and a reason.", "Save it. To go back, type in the default value that is shown."] }],
    screens: [{ shot: "admin-settings", title: "Settings with one open" }],
    rest: ["admin.setting"],
    restHead: ["Every setting", "What each setting does. The limits apply to everyone on the site."],
  },
  {
    slug: "audit-log",
    title: "Audit logs",
    description: "For administrators: who did what, to which entry, why and when.",
    intro: ["The audit log records every action of the staff, newest first. Entries cannot be changed or deleted. Open it under Admin, Settings, Audit logs."],
    tasks: [{ title: "Find out who changed something", steps: ["Choose the kind of entry, such as a resource, a user or a setting.", "Paste the ID of the entry if you have it, or type the name of the action.", "Press Apply filters and read the reasons."] }],
    screens: [{ shot: "admin-audit", title: "The log" }],
    rest: ["admin.audit"],
  },
  {
    slug: "searches-without-results",
    title: "Searches without results",
    description: "For administrators: what students searched for and did not find, to spot courses missing from the catalogue.",
    intro: ["Each row is a search that found nothing, with how often it was made. A common one often means that a course is missing, or that students know it by another name."],
    tasks: [{ title: "Close a gap", steps: ["Look at the searches with the highest count.", "Add the missing course, or add the search words as another name of an existing course."] }],
    screens: [{ shot: "admin-searches", title: "The list" }],
    rest: ["admin.noresults"],
  },
];

export const docsGroups: DocsGroup[] = [
  { title: "Start here", text: "What the archive is, how to get an account, and how to move around.", pages: start },
  { title: "Find files", text: "Search the archive, read about a file and download it.", pages: find },
  { title: "Share files", text: "Send your own material and follow it through review.", pages: share },
  { title: "Your account", text: "Your details, saved files, emails and messages.", pages: own },
  { title: "Moderators", text: "Check uploads, settle reports and handle requests.", pages: review },
  { title: "Administrators", text: "Run the catalogue, the people and the settings.", pages: admin },
];

export const docsPages = docsGroups.flatMap((group) => group.pages);
export const docsHref = (slug: string) => `/docs/${slug}`;
