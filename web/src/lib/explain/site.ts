import type { Explanation } from "./index";

/** Header, footer, home page, schools and sign-in. */
export const site: Record<string, Explanation> = {
  "focus.toggle": {
    title: "Focus mode",
    body: "Focus mode is on. Point at a card, a button or a value and a bubble explains what it is for. On a phone, the first tap explains and the second tap uses it. Press Escape or this button to turn it off.",
  },
  "header.brand": {
    title: "NustVerse home",
    body: "Takes you to the home page, which introduces the archive and lists the schools. You stay signed in.",
  },
  "nav./dashboard": {
    title: "Dashboard",
    body: "Your starting page after sign-in. It brings together your recent uploads and their review status, the courses you follow and new material for them.",
  },
  "nav./browse": {
    title: "Browse",
    body: "Opens the archive of past papers, notes, assignments and other course material. You can search it and narrow the list by school, course, term, instructor or type.",
  },
  "nav./contribute": {
    title: "Upload",
    body: "Share your own material with other students. You choose the course and type, add the files and confirm you may share them. A moderator checks each upload before anyone else can see it.",
  },
  "nav./schools": {
    title: "Schools",
    body: "Lists every NUST school in the archive with its courses. Use it when you know the school or department but not the course code.",
  },
  "nav./docs": {
    title: "Docs",
    body: "Opens the documentation. It shows every screen with a numbered picture and says what each part does. You can read it without signing in.",
  },
  "nav./review": {
    title: "Review",
    body: "The work area for moderators. It holds the uploads waiting for a decision, requests for new courses or instructors, and files that students reported. Only staff accounts see this link.",
  },
  "nav./admin": {
    title: "Admin",
    body: "The control area for administrators: accounts, roles, the course catalogue, platform settings and the activity record. Only accounts with administrator access see this link.",
  },
  "nav./notifications": {
    title: "Notifications",
    body: "Opens your full inbox of messages from NustVerse, such as review decisions on your uploads and new material in courses you follow.",
  },
  "nav./profile": {
    title: "Profile",
    body: "Your photo, name and academic details, together with your bookmarks, uploads, requests and followed courses.",
  },
  "nav./settings": {
    title: "Settings",
    body: "Change your password, choose which emails you receive and decide what other students can see on your public profile.",
  },
  "header.search": {
    title: "Search courses",
    body: "Type a course code, a course title or an instructor's name and press Enter. The results open on the Browse page, where you can narrow them further.",
  },
  "header.notifications": {
    title: "Notifications",
    body: "Shows your latest messages without leaving the page. The number counts the ones you have not read yet. It updates by itself while the page is open.",
  },
  "header.account": {
    title: "Your account",
    body: "Opens a small menu with your profile, your settings and Sign out. Staff also find links to their work areas here.",
  },
  "header.signIn": {
    title: "Sign in",
    body: "Opens the sign-in page. You need a verified NUST email address to browse files, upload and follow courses. New students can create an account on the same page.",
  },
  "header.menu": {
    title: "Menu",
    body: "Opens the list of pages on small screens. On a wide screen the same links sit across the top bar.",
  },
  "auth.intro": {
    title: "Your NustVerse account",
    body: "The heading says what this page is for: signing in, choosing a password from an emailed link, or setting a new one. Accounts are only for people with an official NUST email address.",
  },
  "auth.tabs": {
    title: "Sign in or create account",
    body: "Switch between signing in to an account you already have and creating a new one. You can also move between the two tabs with the left and right arrow keys.",
  },
  "auth.tabSignin": {
    title: "Sign in tab",
    body: "Shows the form for people who already have an account. Enter your NUST email and your password. If you only just signed up, open the link in your email first and choose a password.",
  },
  "auth.tabSignup": {
    title: "Create account tab",
    body: "Shows the form for new students. You give your name and NUST email, and we email you a link where you choose your password. You cannot sign in until you have used that link.",
  },
  "auth.microsoft": {
    title: "Sign in with Microsoft",
    body: "Signs you in with your NUST Microsoft account instead of a password. It takes you to the Microsoft page and brings you back here. The account must use an official NUST email address.",
  },
  "auth.email": {
    title: "NUST email",
    body: "Your official NUST email address. The hint under the box shows which email endings are accepted when you create an account. Use the same address each time you sign in.",
  },
  "auth.password": {
    title: "Password",
    body: "The password you chose from the link in your email. It is checked when you press Sign in. If you have forgotten it, use Forgot password under the button.",
  },
  "auth.showPassword": {
    title: "Show or hide password",
    body: "Switches between dots and the letters you typed, so you can check for typing mistakes. Only turn it on when nobody else can see your screen.",
  },
  "auth.signInButton": {
    title: "Sign in",
    body: "Checks your email and password. If they match, you go on to the page that sent you here. If you only just signed up, open the link in your email first.",
  },
  "auth.forgot": {
    title: "Forgot password",
    body: "Opens a short form where you enter your NUST email. If an account exists for that address, we email you a link for choosing a new password.",
  },
  "auth.resend": {
    title: "Resend verification email",
    body: "Use this when your first verification email never arrived or its link no longer works. You enter your NUST email and we send a fresh link.",
  },
  "auth.fullName": {
    title: "Full name",
    body: "Your name as it appears on your CMS. It is shown with your uploads, so use your real name. You can complete the rest of your details on your profile after you sign in.",
  },
  "auth.signUpButton": {
    title: "Create account",
    body: "Sends a link to your NUST email. Nothing is finished until you open that link and choose a password. The button stays off until the accepted email endings have loaded.",
  },
  "auth.smallPrint": {
    title: "About your email",
    body: "Only addresses from official NUST domains can register. We email you a link, and you choose your password when you open it, so this form never asks for one.",
  },
  "auth.back": {
    title: "Back to sign in",
    body: "Takes you back to the sign-in page. Nothing is sent when you press it, and no account changes.",
  },
  "auth.sent": {
    title: "Email sent",
    body: "Confirms that the email went to the address shown. Open the newest email in that inbox. The link expires after 24 hours, so ask for a new one if it has run out.",
  },
  "auth.sendReset": {
    title: "Send reset link",
    body: "Emails a link for choosing a new password if an account exists for that address. Open the link in the newest email you receive.",
  },
  "auth.sendVerification": {
    title: "Send verification link",
    body: "Emails a fresh verification link to the address you typed. Use it when the first email never arrived or its link stopped working.",
  },
  "auth.checkInbox": {
    title: "Check your inbox",
    body: "We sent a link to the address shown. Open it and choose your password. If you already have an account, for example through Microsoft sign-in, the same link sets a password for it.",
  },
  "auth.sendAgain": {
    title: "Send the link again",
    body: "Asks for another email to the same address. Wait a minute between tries, and open the newest email when it arrives.",
  },
  "auth.again": {
    title: "Link requested again",
    body: "Confirms that a new email was requested. Wait a minute between tries, and open the newest email.",
  },
  "auth.signedIn": {
    title: "You are signed in",
    body: "Shows that sign-in worked. Continue takes you to the page you wanted, or you can open your profile first to check your details.",
  },
  "auth.continue": {
    title: "Continue",
    body: "Takes you on to the page you were trying to reach before you were asked to sign in.",
  },
  "auth.openProfile": {
    title: "Open profile",
    body: "Opens your academic profile, where you can check your name, school and programme.",
  },
  "auth.ended": {
    title: "You were signed out",
    body: "NustVerse stays open in one browser at a time, so signing in somewhere else ends the session here. Sign in again to carry on.",
  },
  "auth.destination": {
    title: "Where you will go",
    body: "A reminder of what you asked for before you were sent to sign in, such as a school's course files. After you sign in you go straight there.",
  },
  "auth.notice": {
    title: "Verified access required",
    body: "What you tried to do needs a verified NUST student account, for example downloading, bookmarking, voting or uploading. Sign in or create an account to continue.",
  },
  "auth.error": {
    title: "Problem with the form",
    body: "A message about what went wrong, such as a wrong password or an email that could not be sent. Read it, fix the field it mentions and try again.",
  },
  "auth.newPassword": {
    title: "New password",
    body: "The password you will use to sign in from now on. The hint under the box lists the rules, and the form tells you if yours does not meet them.",
  },
  "auth.repeatPassword": {
    title: "Confirm password",
    body: "Type the same password again to catch typing mistakes. The form will not continue if the two do not match.",
  },
  "auth.verifySubmit": {
    title: "Finish",
    body: "Completes what the link in your email was for: creating your account, choosing a new password or confirming an email address. After a password is set you are signed in and taken to your profile.",
  },
  "auth.newLink": {
    title: "Get a new link",
    body: "Takes you to the sign-in page, where you can ask for a fresh email. Use it when this link is invalid, expired or already used.",
  },
  "auth.noLink": {
    title: "No link found",
    body: "This page only works from the link in an email we sent you. Open that email in your NUST inbox and use its link, or go back to sign in.",
  },
  "auth.confirmation": {
    title: "Email confirmed",
    body: "Tells you the result of using an email link, for example that your address was updated. If a second inbox must confirm a change, the message says so.",
  },
  "auth.callback": {
    title: "Microsoft sign-in",
    body: "Shows progress while NustVerse finishes signing you in with Microsoft. If it fails, the reason is shown here and you can go back to sign in.",
  },
  "footer.copy": {
    title: "About NustVerse",
    body: "The site name and the current year. NustVerse is built by students for students at NUST.",
  },
  "footer.schools": {
    title: "Schools",
    body: "Opens the list of NUST schools and campuses. It is the one page of the archive that works before you sign in.",
  },
  "footer.browse": {
    title: "Browse",
    body: "Opens the archive of past papers, notes and other course material. You need to be signed in with a NUST email to see the files.",
  },
  "footer.upload": {
    title: "Upload",
    body: "Opens the form for sharing your own course material. A moderator checks every upload before other students can see it.",
  },
  "footer.docs": {
    title: "Docs",
    body: "Opens the documentation. It shows every screen with a numbered picture and says what each part does. You can read it without signing in.",
  },
  "footer.github": {
    title: "Source code",
    body: "Opens the project on GitHub, where the code of this site is kept. You only need it if you are curious how the site is built.",
  },
  "footer.api": {
    title: "API documentation",
    body: "Opens the technical description of the site's API. It is written for developers and is not needed to use the site.",
  },
  "header.identity": {
    title: "Your account details",
    body: "Your photo, your name and the email address you signed in with. Until your name is set, it shows Your account.",
  },
  "header.signOut": {
    title: "Sign out",
    body: "Ends your session on this device and takes you to the home page. Next time you will need to enter your email and password again.",
  },
  "header.error": {
    title: "Problem signing out",
    body: "Shows why signing out did not work, for example a lost connection. Try the Sign out button again.",
  },
  "header.notifPanel": {
    title: "Latest notifications",
    body: "A short list of your five newest messages, such as review decisions on your uploads and new files in courses you follow. It refreshes while it is open.",
  },
  "header.notifError": {
    title: "Could not load",
    body: "The list of notifications could not be fetched. Check your connection, then close and open the bell again.",
  },
  "header.notifEmpty": {
    title: "All caught up",
    body: "You have no notifications yet. When one of your uploads is reviewed or a course you follow gets new material, it shows here.",
  },
  "header.seeAll": {
    title: "See all notifications",
    body: "Opens the full notifications page. There you can filter by unread, your uploads or new files in your courses, and load older messages.",
  },
  "landing.hero": {
    title: "NustVerse home page",
    body: "The first page of the site. It introduces the archive of course files and shows how it looks. Scroll down for the list of every school and campus.",
  },
  "landing.phone": {
    title: "Example course page",
    body: "A drawing of a phone showing a sample course page. The files in it are examples, not real downloads. Sign in to see the real files for your courses.",
  },
  "landing.sampleFile": {
    title: "Example file",
    body: "A sample file row, like those in a real course: the file type, a title, the kind of material with its term, and the size. These ones are only examples.",
  },
  "landing.intro": {
    title: "What NustVerse is",
    body: "Past papers, notes, slides and lab manuals from earlier batches, each checked by a moderator before it is listed. The buttons below take you into the site.",
  },
  "landing.dashboard": {
    title: "Open your dashboard",
    body: "Takes you to your dashboard, with your uploads, your followed courses and new material. It replaces the sign-up buttons because you are already signed in.",
  },
  "landing.browse": {
    title: "Browse courses",
    body: "Opens the archive so you can search past papers, notes and lab manuals and narrow them by school, course and term.",
  },
  "landing.signup": {
    title: "Create account",
    body: "Opens the sign-in page on its Create account tab. You need an official NUST email address, and we email you a link for choosing your password.",
  },
  "landing.signin": {
    title: "Sign in",
    body: "Opens the sign-in page for students who already have an account. You sign in with your NUST email and your password.",
  },
  "landing.totals": {
    title: "Size of the catalogue",
    body: "How many courses, schools and campuses the catalogue holds. The figures are saved with the page, so they can be a little behind the live archive.",
  },
  "landing.schools": {
    title: "Schools and campuses",
    body: "Every NUST campus with its schools. Pick a school to open its courses in the archive. If you are not signed in yet, you are asked to sign in first.",
  },
  "landing.campus": {
    title: "Campus",
    body: "One campus and the schools that belong to it. Its city and its number of schools are shown in the heading.",
  },
  "landing.campusMeta": {
    title: "City and number of schools",
    body: "The city where this campus is, and how many of its schools are listed below.",
  },
  "landing.school": {
    title: "School",
    body: "Opens the archive filtered to this school, so you see only its courses. If you are not signed in, you are asked to sign in first and then taken there.",
  },
  "landing.schoolCount": {
    title: "Number of courses",
    body: "How many courses this school has in the catalogue. It counts courses, not files.",
  },
  "landing.schoolCodes": {
    title: "Sample course codes",
    body: "A few course codes from this school, to give you an idea of the subjects it teaches.",
  },

  // Documentation.
  "docs.home": {
    title: "Documentation overview",
    body: "Goes back to the list of every documentation page, sorted by what you want to do: find files, share files, review uploads or run the archive.",
  },
  "docs.page": {
    title: "Documentation page",
    body: "Opens the guide for one screen. It explains what the screen is for, how to do the common tasks, and what each part of it does.",
  },
  "docs.menu": {
    title: "All docs",
    body: "Opens the list of documentation pages. It closes again when you pick one.",
  },
  "docs.picture": {
    title: "Numbered picture",
    body: "A picture of the real screen with sample data. Each number matches one description in the list. Point at a number to see which part it means, or select it to jump to its text.",
  },
  "docs.previous": {
    title: "Previous page",
    body: "Opens the guide that comes before this one in the list, so you can read the documentation in order.",
  },
  "docs.next": {
    title: "Next page",
    body: "Opens the guide that comes after this one in the list, so you can read the documentation in order.",
  },
};
