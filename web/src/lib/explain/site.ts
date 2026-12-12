import type { Explanation } from "./index";

/** Header, footer, home page, schools and sign-in. */
export const site: Record<string, Explanation> = {
  "focus.toggle": {
    title: "Focus mode",
    body: "Focus mode is on. Point at a card, a button or a value, or tap it on a phone, and a bubble explains what it is for. Everything still works while it is on. Press Escape or this button to turn it off.",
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
};
