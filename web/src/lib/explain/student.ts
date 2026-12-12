import type { Explanation } from "./index";

/** Dashboard, browse, courses, upload, profile, settings and notifications. */
export const student: Record<string, Explanation> = {  "dashboard.welcome": {
    title: "Welcome banner",
    body: "Greets you by first name and shows how many courses you follow. New files in those courses appear on this page first. The photo is only decoration.",
  },
  "dashboard.greeting": {
    title: "Greeting",
    body: "The greeting changes with the time of day on your device: morning, afternoon or evening. It is only a welcome and changes nothing on the page.",
  },
  "dashboard.followed": {
    title: "Courses you follow",
    body: "How many courses you follow. Files published in those courses are what this page shows as new. You can follow more courses from any course page.",
  },
  "dashboard.browseCourses": {
    title: "Browse your courses",
    body: "Opens the archive, where you can look through the files of your courses and follow more of them.",
  },
  "dashboard.newThisWeek": {
    title: "New files this week",
    body: "How many files were published this week in the courses you follow. The week runs from Monday to Sunday. The list beside it shows them day by day.",
  },
  "dashboard.week": {
    title: "New this week",
    body: "A week of new files in the courses you follow. Pick a day to list what was published on it, and use the arrows to look at other weeks. A week runs from Monday to Sunday.",
  },
  "dashboard.weekOlder": {
    title: "Earlier week",
    body: "Shows the week before the one on screen. You can go back several weeks, and the button turns off when you reach the oldest week available.",
  },
  "dashboard.weekNewer": {
    title: "Later week",
    body: "Moves forward one week, back towards the current week. It is turned off while you are looking at the current week.",
  },
  "dashboard.days": {
    title: "Days of the week",
    body: "Seven buttons, Monday to Sunday. Each shows how many files were published in your followed courses that day. Days that have not happened yet are turned off.",
  },
  "dashboard.day": {
    title: "Day button",
    body: "Pick it to list the files published on that day in your followed courses. The number on it is how many there were.",
  },
  "dashboard.dayCount": {
    title: "Files that day",
    body: "How many files were published in your followed courses on this day. Days still to come show nothing.",
  },
  "dashboard.dayLabel": {
    title: "Chosen day",
    body: "The full date of the day you picked. The list below shows the files published on that day.",
  },
  "dashboard.dayFile": {
    title: "A new file",
    body: "One new file: the time it was published, its course code, its title and its type. Select it to open its details, where you can read about it and download it.",
  },
  "dashboard.dayEmpty": {
    title: "Nothing that day",
    body: "No file was published in your followed courses on this day. Try another day, or follow more courses to see more here.",
  },
  "dashboard.dayMore": {
    title: "More files in Browse",
    body: "This list shows only the latest few files of the week. The link opens Browse with the newest files first, so you can see the rest.",
  },
  "dashboard.followCourses": {
    title: "Find courses to follow",
    body: "You do not follow any course yet, so nothing can show as new. This opens Browse, where every course page has a Follow button.",
  },
  "dashboard.failed": {
    title: "Weekly figures unavailable",
    body: "The weekly figures could not be loaded, so an empty week is shown instead. Reload the page to try again.",
  },
  "dashboard.range": {
    title: "Week shown",
    body: "The week these figures cover. It says This week, or Week of followed by the date of that Monday if you have gone back.",
  },
  "dashboard.uploads": {
    title: "Your uploads",
    body: "Your latest uploads with their current status. The line under the title counts how many are published, in review or waiting for changes. Select a row to see how far its review has got.",
  },
  "dashboard.uploadsAll": {
    title: "See all uploads",
    body: "Opens your profile on the My uploads tab, where all of your uploads are listed, not just the latest few.",
  },
  "dashboard.uploadsEmpty": {
    title: "No uploads yet",
    body: "You have not shared anything yet. Whatever you upload will be listed here with its status, from the moment you save it.",
  },
  "dashboard.uploadsStart": {
    title: "Upload material",
    body: "Opens the upload form, where you pick the course, add your files and send them for review.",
  },
  "dashboard.uploadRow": {
    title: "One of your uploads",
    body: "Shows the title, the course, the date it last changed and its status. Select it to open the review progress for that file.",
  },
  "dashboard.uploadTitle": {
    title: "Upload title",
    body: "The title you gave this upload. A draft that has no title yet shows Untitled draft.",
  },
  "dashboard.uploadCourse": {
    title: "Course",
    body: "The code of the course this upload belongs to, so you can tell similar uploads apart.",
  },
  "dashboard.uploadDate": {
    title: "Date",
    body: "The date this upload last changed, for example when you saved it or when its status moved on.",
  },
  "dashboard.uploadStatus": {
    title: "Upload status",
    body: "Where this upload is now, for example Draft, Processing, In review, Published or Changes requested. Only published files are visible to other students. On hold, not published means a moderator must look at it first.",
  },
  "dashboard.uploadChevron": {
    title: "Open details",
    body: "The arrow shows that the row can be opened. Opening it shows the checks your file goes through and which one it has reached.",
  },
  "dashboard.uploadFeedback": {
    title: "Reviewer feedback",
    body: "The reason a reviewer gave when they asked for changes or did not accept this upload. Read it before you edit or share the file again.",
  },
  "dashboard.uploadDraft": {
    title: "Draft",
    body: "A draft is saved but not sent, so reviewers cannot see it. Finish upload takes you back to the form to complete it and send it for review.",
  },
  "dashboard.uploadFinish": {
    title: "Finish upload",
    body: "Opens the upload form with this draft filled in, so you can complete it and send it for review.",
  },
  "dashboard.uploadTracker": {
    title: "Review progress",
    body: "The steps this file goes through before it is listed, with the current step marked. It checks again by itself while the file is still being processed.",
  },
  "dashboard.requests": {
    title: "Your catalogue requests",
    body: "Courses or instructors you asked us to add because they were missing. These are requests, not files. Each one shows whether it is waiting, approved or rejected.",
  },
  "dashboard.requestsAll": {
    title: "See all requests",
    body: "Opens your profile on the Requests tab, where every request you have sent is listed.",
  },
  "dashboard.requestRow": {
    title: "One request",
    body: "The name you asked for, its status, what kind of entry it is and the date you sent it.",
  },
  "dashboard.requestStatus": {
    title: "Request status",
    body: "Awaiting moderator review, awaiting administrator review, approved or rejected. Approved means the reviewers accepted your request.",
  },
  "dashboard.requestFeedback": {
    title: "Reviewer feedback",
    body: "The reason given when your request was rejected. It helps you send a better request next time.",
  },
  "dashboard.downloads": {
    title: "Downloads",
    body: "The number is how many files you downloaded or opened in the week shown, with the change against the week before. The line chart below adds the files you bookmarked each day.",
  },
  "dashboard.downloadsCount": {
    title: "Downloads this week",
    body: "How many times you downloaded or opened a file in the week shown. It counts only your own activity, not other students.",
  },
  "dashboard.downloadsChange": {
    title: "Change on last week",
    body: "Compares your downloads with the week before. A plus means more than before and a minus means fewer. New this week means you had none the week before.",
  },
  "dashboard.downloadsChart": {
    title: "Downloads line",
    body: "One point for each day from Monday to Sunday. Each point adds the files you downloaded and the files you bookmarked that day, so a higher point means a busier day.",
  },
  "dashboard.activity": {
    title: "Activity",
    body: "Bars show the new files published in your followed courses each day. The line shows your own activity: downloads, bookmarks, helpful votes and uploads. Today and the two busiest days stand out.",
  },
  "dashboard.activityBar": {
    title: "New files per day",
    body: "One bar for each day, showing how many files were published in the courses you follow. The highlighted bars are today and the two busiest days.",
  },
  "dashboard.activityLine": {
    title: "Your activity",
    body: "The line follows how much you did each day: downloads, bookmarks, helpful votes and uploads added together. A higher point means a busier day for you.",
  },
  "dashboard.activityDays": {
    title: "Days",
    body: "The days of the week, Monday to Sunday, for the bars and the line above.",
  },
  "dashboard.map": {
    title: "New files map",
    body: "A grid of when new files appear in the courses you follow. Each column is a day and each row is a two-hour slot, so you can see the times it is worth checking.",
  },
  "dashboard.mapCell": {
    title: "Two-hour slot",
    body: "One two-hour slot on one day. Its shade shows how many files were published then compared with the busiest slot of the week. An empty square means none.",
  },
  "dashboard.mapDay": {
    title: "Day label",
    body: "The day this column of the map shows. Times on the map follow the platform's time zone, which may differ from your device.",
  },
  "dashboard.mapHours": {
    title: "Hours of the day",
    body: "The time of day for the rows, from 12 am at the top to the evening at the bottom, in the platform's time zone.",
  },
  "dashboard.mapLegend": {
    title: "High, medium and low",
    body: "Explains the shades. High is a slot with more than two thirds of the busiest slot's files, medium is more than a third, and low is anything less but not empty.",
  },
  "dashboard.streak": {
    title: "Your streak",
    body: "Counts how many days in a row you have been active on NustVerse, ending today, or ending yesterday if you have not done anything yet today. The stars show the current week.",
  },
  "dashboard.streakTrophy": {
    title: "Streak star",
    body: "A star beside your streak message. It is only decoration and has no action.",
  },
  "dashboard.streakCount": {
    title: "Streak length",
    body: "The number of days in a row you have been active. It says Start a streak today when you have no streak at the moment.",
  },
  "dashboard.streakRules": {
    title: "What counts",
    body: "Downloads, bookmarks, helpful votes and uploads each count as activity for the day. Just browsing does not count.",
  },
  "dashboard.streakDays": {
    title: "Active days this week",
    body: "Seven stars, Monday to Sunday. A marked star is a day you were active, by downloading, bookmarking, voting helpful or uploading. It always shows the current week.",
  },
  "dashboard.uploadButton": {
    title: "Upload material",
    body: "Opens the upload form so you can share your own course material. It only appears if your account is allowed to upload.",
  },
  "tracker.card": {
    title: "What happens after you submit",
    body: "The five steps every file goes through before it is listed: quarantine, a malware scan, a content check, review by a moderator and publication. Nothing is public before the last step.",
  },
  "tracker.inline": {
    title: "Review progress",
    body: "The checks this file has passed and the one it is on now. It updates by itself while the file is being checked or is waiting for a moderator.",
  },
  "tracker.current": {
    title: "Current status",
    body: "The status of this file right now. If a reviewer asked for changes or rejected it, their reason is shown beside it.",
  },
  "tracker.status": {
    title: "Status",
    body: "The state of this upload, for example Processing, In review or Published. On hold, not published means an automatic check flagged it and a moderator must decide.",
  },
  "tracker.reason": {
    title: "Reviewer's reason",
    body: "The explanation a reviewer gave with their decision. It is shown only while that decision still applies, so it disappears after you resubmit.",
  },
  "tracker.held": {
    title: "On hold",
    body: "An automatic check found something that needs a person to look, such as abusive language or an image that may be inappropriate. Other students cannot see the file until a moderator decides. The check can be wrong.",
  },
  "tracker.steps": {
    title: "The five checks",
    body: "The steps run in order from top to bottom. Once the upload exists, each one shows Done, In progress, Waiting, Flagged or Needs attention.",
  },
  "tracker.quarantine": {
    title: "Quarantined",
    body: "Your file is first stored in a separate, isolated area and is never served to anyone from there. It stays there while the checks run.",
  },
  "tracker.scan": {
    title: "Malware and hash scan",
    body: "The file is scanned for malware. Its fingerprint, called a hash, is also compared with files already in the archive, so exact duplicates are caught.",
  },
  "tracker.content": {
    title: "Content check",
    body: "Automatic tools look for abusive language and inappropriate images. A flagged file is not rejected by the tools alone: it waits for a moderator's decision.",
  },
  "tracker.moderator": {
    title: "Moderator review",
    body: "A moderator checks the course, term, instructor and whether you may share the material. They can publish it, ask for changes or reject it.",
  },
  "tracker.published": {
    title: "Published",
    body: "The file appears in the archive. Other students can then find it and download it through a signed download link.",
  },
  "tracker.stageState": {
    title: "Step state",
    body: "Shows where the file is on this step: Done, In progress, Waiting, Needs attention, Flagged or Rejected.",
  },
  "browse.search": {
    title: "Search and filters",
    body: "Type to search the archive by course code, title or instructor, then narrow the list with the filters. Your choices are kept in the page address, so you can share the link.",
  },
  "browse.searchBox": {
    title: "Search box",
    body: "Type a course code, a course title or an instructor name. From two letters on, suggestions appear, and picking one takes you straight to that course or instructor.",
  },
  "browse.suggestions": {
    title: "Suggestions",
    body: "Matches for what you have typed so far. Use the arrow keys and Enter, or select one, to go straight to it. Press Escape to close the list.",
  },
  "browse.searchButton": {
    title: "Search",
    body: "Runs the search with the words you typed and keeps the filters you have set. It is turned off while results are loading.",
  },
  "browse.sort": {
    title: "Sort",
    body: "Choose how results are ordered: newest first, most helpful first, or best match for your search words. The list reloads as soon as you change it.",
  },
  "browse.filters": {
    title: "Filters",
    body: "Narrow the results by campus, school, course, term and type of material. More filters adds programme, instructor and file format. Each choice reloads the list.",
  },
  "browse.campus": {
    title: "Campus",
    body: "Shows only files from schools on this campus. Choosing a campus also limits the School list to that campus.",
  },
  "browse.school": {
    title: "School",
    body: "Shows only files for the courses of one school. When you arrive with no search or filter, the page starts with your own school from your profile. Choose All schools to see everything.",
  },
  "browse.course": {
    title: "Course",
    body: "Pick one course to see only its files. You need to choose a school first. Typing a code or part of a title narrows the list.",
  },
  "browse.term": {
    title: "Term",
    body: "Shows only files from one term, such as a semester of a year. The newest terms are listed first in the list.",
  },
  "browse.type": {
    title: "Material type",
    body: "Shows only one kind of material, such as past papers, notes or lab manuals. Any type shows everything.",
  },
  "browse.moreFilters": {
    title: "More filters",
    body: "Shows or hides the extra filters: programme, instructor and file format. It opens by itself when one of them is already set.",
  },
  "browse.clearFilters": {
    title: "Clear",
    body: "Removes every filter and shows all schools. Your search words and sort order stay as they are.",
  },
  "browse.programme": {
    title: "Programme",
    body: "Shows only files for courses in one degree programme. You need to choose a school first. Type to search the long list.",
  },
  "browse.instructor": {
    title: "Instructor",
    body: "Shows only files for one instructor. The names are in alphabetical order.",
  },
  "browse.format": {
    title: "File format",
    body: "Shows only files of one type, such as PDF, DOCX or PPTX. Any format shows every type of file again.",
  },
  "browse.campusNote": {
    title: "Pick a school",
    body: "You chose a campus but no school, so the results are not narrowed yet. Pick a school to see only its files on this campus.",
  },
  "browse.filtersError": {
    title: "Filters did not load",
    body: "The lists of campuses, schools or courses could not be loaded, so the filters are not available. Reload the page to try again.",
  },
  "browse.results": {
    title: "Results",
    body: "The files that match your search and filters. The heading says how many there are, and the line under it repeats your main settings. Select a title to read about a file.",
  },
  "browse.count": {
    title: "Number of files",
    body: "How many files match your search and filters. It says Loading files while the list is being fetched.",
  },
  "browse.scope": {
    title: "What the list covers",
    body: "Repeats the main settings of this list: the course, the school, the campus and the sort order.",
  },
  "browse.error": {
    title: "Could not load results",
    body: "The search failed, for example because of a lost connection. Your filters are kept. Change one or search again to retry.",
  },
  "browse.empty": {
    title: "Nothing found",
    body: "No files match the words and filters you set. Try another course code, check the term, or clear the filters.",
  },
  "browse.emptyClear": {
    title: "Clear filters",
    body: "Starts again with every school and no other filters, so you can search the whole archive.",
  },
  "browse.pages": {
    title: "Result pages",
    body: "Moves between pages of results. The text on the left says which files are on this page and how many there are altogether.",
  },
  "browse.showing": {
    title: "Showing",
    body: "Where this page sits in the full list, for example the first to the twentieth file out of all matches.",
  },
  "browse.previous": {
    title: "Previous page",
    body: "Goes back one page of results. It is greyed out and does nothing while you are on the first page.",
  },
  "browse.next": {
    title: "Next page",
    body: "Goes to the next page of results. It is greyed out and does nothing when there are no more results.",
  },
  "browse.pageCount": {
    title: "Page number",
    body: "Which page of the results you are on and how many pages there are in all. It is shown when the total is known.",
  },
  "browse.pageNumber": {
    title: "Go to page",
    body: "Jumps straight to this page of results, so you do not have to step through the pages in between one by one.",
  },
  "browse.pageCurrent": {
    title: "Current page",
    body: "The page you are on now. It is not a link, so selecting it does nothing.",
  },
  "browse.row": {
    title: "A file",
    body: "One file in the archive. Select its title or the row to read its details, Download to get it, the heart to say it helped you and the bookmark to save it for later.",
  },
  "browse.fileMark": {
    title: "File type",
    body: "The format of the file, such as PDF, DOCX or PPTX. Material that is a link to another website is marked URL.",
  },
  "browse.courseLink": {
    title: "Course",
    body: "The course this file belongs to. Select it to open the course page with all of its files and terms.",
  },
  "browse.noCode": {
    title: "No course code",
    body: "This course has no official code in the catalogue, so its title is shown in the place of a code.",
  },
  "browse.openTitle": {
    title: "File title",
    body: "Opens the details of this file. You can read about it, preview some types, download it and report a problem there.",
  },
  "browse.details": {
    title: "File details",
    body: "The kind of material, the term, the file format or formats and the total size. A shared link shows Link instead of a size.",
  },
  "browse.people": {
    title: "School and people",
    body: "The school and campus, the instructor, and the student who uploaded the file, with their year in brackets if known.",
  },
  "browse.uploader": {
    title: "Uploader",
    body: "The student who shared this file. Select the name to open their public profile with the files they have published.",
  },
  "browse.helpful": {
    title: "Helpful",
    body: "Tells other students this file was useful. The number is how many have said so. Select it again to take your vote back.",
  },
  "browse.bookmark": {
    title: "Bookmark",
    body: "Saves the file to your profile for later. Select it again to remove the bookmark. Your bookmarks are listed on your profile under Saved bookmarks.",
  },
  "browse.download": {
    title: "Download",
    body: "Opens the file's details with the download ready. Downloads are for verified NUST students.",
  },
  "browse.openLink": {
    title: "Open link",
    body: "Opens the file's details, where the link to the material, which is kept on another website, is ready to open.",
  },
  "browse.actionError": {
    title: "Could not save",
    body: "Your helpful vote or bookmark could not be saved, for example because of a lost connection. Try again.",
  },
  "combo.clear": {
    title: "Clear choice",
    body: "Removes your choice so that the filter or field is empty again, and the list shows everything once more.",
  },
  "combo.list": {
    title: "Matching choices",
    body: "The options that match what you typed. Use the arrow keys and Enter, or select one with the pointer. Press Escape to close the list.",
  },
  "combo.courses": {
    title: "Matching courses",
    body: "Courses that match the code or title you typed. Where a course is marked Following or Your programme, those courses are listed first. Keep typing if the list is long.",
  },
  "drawer.course": {
    title: "Course and term",
    body: "The course code, the term and the kind of material for the file you opened.",
  },
  "drawer.close": {
    title: "Close",
    body: "Closes the details window and returns you to the list or page where you were, with nothing changed.",
  },
  "drawer.title": {
    title: "File title",
    body: "The title the uploader gave this file. Below it are the course name, school and campus.",
  },
  "drawer.courseLine": {
    title: "Course",
    body: "The course this file belongs to, with its school and campus. Select the course name to open the course page.",
  },
  "drawer.instructor": {
    title: "Instructor",
    body: "The instructor of the course offering this file belongs to. It says Unknown instructor if that was not recorded.",
  },
  "drawer.uploader": {
    title: "Uploaded by",
    body: "The student who shared this file, with their year in brackets if known. Select the name to see their public profile.",
  },
  "drawer.revised": {
    title: "Last revised",
    body: "The date the record of this file last changed, for example when it was revised or reviewed.",
  },
  "drawer.file": {
    title: "File",
    body: "The format and size of each file in this upload, or External link if the material is kept on another website.",
  },
  "drawer.about": {
    title: "About this file",
    body: "The uploader's description and tags. Tags are short keywords that help other students find the file.",
  },
  "drawer.verify": {
    title: "Verification",
    body: "A reminder that every file is checked for malware, file signatures and duplicate uploads before it is published.",
  },
  "drawer.scan": {
    title: "Scan passed",
    body: "All of this upload's files passed the automatic malware scan. It appears only when every file has passed.",
  },
  "drawer.hash": {
    title: "SHA-256 fingerprint",
    body: "A long code worked out from the exact contents of the file. Two files with the same code are identical, which is how duplicate uploads are caught.",
  },
  "drawer.download": {
    title: "Download",
    body: "Where you get the file. Downloads are limited to verified NUST students. A file that has been hidden for review cannot be downloaded.",
  },
  "drawer.downloadFile": {
    title: "Download file",
    body: "Starts the download of this file. If the upload has several files, each one has its own button with its name.",
  },
  "drawer.openLink": {
    title: "Open material link",
    body: "Opens the material in a new tab on another website. Only links that pass the site's checks are offered.",
  },
  "drawer.downloaded": {
    title: "Download requested",
    body: "Your browser has been asked to download the file. If nothing happens, check your downloads or try again.",
  },
  "drawer.downloadError": {
    title: "Download failed",
    body: "The file could not be fetched, for example because the connection dropped. Try the button again.",
  },
  "drawer.preview": {
    title: "Preview",
    body: "Lets you look at some files, PDFs and images, right here without downloading them. Choose a file below to load it.",
  },
  "drawer.previewButton": {
    title: "Preview a file",
    body: "Loads a preview of this file in the window below. The preview link expires after a while, so choose it again if it stops working.",
  },
  "drawer.previewFrame": {
    title: "Preview window",
    body: "The chosen file shown without downloading it. Use the Download button if you want your own copy.",
  },
  "drawer.previewError": {
    title: "Preview problem",
    body: "The preview could not be shown, or its link expired. Choose the file again, or download it instead.",
  },
  "drawer.related": {
    title: "Related resources",
    body: "Other published files from the same course, with the most helpful ones first. Select one to open it in this window.",
  },
  "drawer.relatedItem": {
    title: "Related file",
    body: "Opens this file in place of the current one. The line under it gives the kind of material and the term.",
  },
  "drawer.report": {
    title: "Report an issue",
    body: "Tell the moderators something is wrong with this file, such as the wrong course, a broken file or a copyright concern. You can report a file once, and enough reports can hide it for review.",
  },
  "drawer.reportReason": {
    title: "Reason",
    body: "Choose the main problem from the list. You must pick one before you can send the report.",
  },
  "drawer.reportNote": {
    title: "Details",
    body: "Explain what is wrong. It is required if you chose Other, and it helps the moderator check the file faster.",
  },
  "drawer.reportSend": {
    title: "Send report",
    body: "Sends your report to the moderators, who will look at the file. You can only report a file once.",
  },
  "drawer.reportDone": {
    title: "Report received",
    body: "Your report was sent. A moderator will review the file, and you cannot send another report for it.",
  },
  "drawer.reportError": {
    title: "Report problem",
    body: "The report could not be sent. Choose a reason, add details if you chose Other, then try again.",
  },
  "course.header": {
    title: "Course",
    body: "The course code and title with its school and campus. If the course is also listed under other names, they appear underneath. The button on the right follows or unfollows the course.",
  },
  "course.follow": {
    title: "Follow course",
    body: "Follow a course to see its new files on your dashboard. The button changes to Following, and selecting it again stops following the course.",
  },
  "course.followError": {
    title: "Could not change follow",
    body: "Your follow choice could not be saved, for example because of a lost connection. Try the button again.",
  },
  "course.error": {
    title: "Could not load",
    body: "Something on this page could not be loaded, for example because the course no longer exists or the connection dropped. Reload the page to try again.",
  },
  "course.aliases": {
    title: "Also listed as",
    body: "Other codes or names this same course is known by, so you can recognise it whichever one you remember.",
  },
  "course.jump": {
    title: "Jump to a term",
    body: "Shown when files exist for more than one term. Each link scrolls to the files of that term, and the newest term comes first.",
  },
  "course.files": {
    title: "Files in this course",
    body: "The published files of this course, grouped by term and then by type of material, newest term first. The heading counts the files on this page of the list.",
  },
  "course.empty": {
    title: "No files yet",
    body: "Nothing has been published for this course on this page. You can be the first to share a paper or notes.",
  },
  "course.upload": {
    title: "Upload material",
    body: "Opens the upload form so you can share material for this course. It only appears if your account is allowed to upload.",
  },
  "course.term": {
    title: "Term",
    body: "All the files from one term of this course, with the instructors who taught it. The files below are grouped by type of material.",
  },
  "course.termInstructors": {
    title: "Instructors",
    body: "The instructors who taught this course in this term, as far as the archive knows.",
  },
  "course.group": {
    title: "Material type",
    body: "The files of one type, such as past papers or slides, from this term. The number beside the heading counts them.",
  },
  "course.groupCount": {
    title: "Number of files",
    body: "How many files of this material type there are in this term, on this page of the list.",
  },
  "course.pages": {
    title: "Pages of files",
    body: "Moves between pages of this course's files. Each page keeps the files grouped by term and by type.",
  },
  "course.offerings": {
    title: "Offerings",
    body: "The terms this course has run, with the instructors and how many files exist for each. Use it to find the term you need.",
  },
  "course.noOfferings": {
    title: "No offerings",
    body: "The catalogue has no term or instructor listed for this course yet, so there is nothing to show here.",
  },
  "course.offering": {
    title: "One offering",
    body: "One run of the course: the term, the instructors who taught it, and how many of its files are on this page.",
  },
  "course.offeringCount": {
    title: "File count",
    body: "How many files from this term are in the list on this page. It is blank when there are none.",
  },
  "course.sideUpload": {
    title: "Share material",
    body: "A prompt to add your own paper or notes for this course. The button opens the upload form if your account may upload.",
  },
  "pager.nav": {
    title: "Pages",
    body: "Moves between pages of a long list. Previous and Next are turned off at the ends of the list.",
  },
  "pager.previous": {
    title: "Previous page",
    body: "Goes back to the page before this one. It is turned off while you are on the first page.",
  },
  "pager.next": {
    title: "Next page",
    body: "Goes to the following page of the list. It is turned off when there are no more pages.",
  },
  "pager.page": {
    title: "Current page",
    body: "The number of the page you are looking at in this list. Use Previous and Next to move to the pages around it.",
  },
  "public.identity": {
    title: "Student profile",
    body: "The public side of one student: their photo, name, programme, school and campus, and how many files they have published. Section and residence appear only if the student chose to show them.",
  },
  "public.avatar": {
    title: "Profile photo",
    body: "The student's photo, or their initials in a coloured circle if they have not added a photo.",
  },
  "public.name": {
    title: "Name",
    body: "The name the student gave on their profile. It is also shown beside the files they upload.",
  },
  "public.academic": {
    title: "Programme and school",
    body: "The student's degree programme, their school and the campus where they study, written on one line.",
  },
  "public.personal": {
    title: "Batch and details",
    body: "The year the student was admitted and their year tag. Section and residence show only if the student chose to share them in their settings.",
  },
  "public.published": {
    title: "Published files",
    body: "How many of this student's uploads have been published in the archive. Files still in review are not counted.",
  },
  "public.helpful": {
    title: "Helpful votes",
    body: "The total number of helpful votes other students have given to this student's published files. It shows how useful their uploads have been.",
  },
  "public.resources": {
    title: "Published resources",
    body: "The files this student has shared that are now in the archive. Select one to read about it and download it.",
  },
  "public.row": {
    title: "A published file",
    body: "Shows the course code, the file's title, its type and course, and the date it was published. Select it to open its details.",
  },
  "public.date": {
    title: "Date",
    body: "The date the file was published, or the date it last changed if it has no publication date.",
  },
  "public.empty": {
    title: "Nothing here",
    body: "This student has no published files on this page of the list, so there is nothing to open here.",
  },
  "public.error": {
    title: "Could not load",
    body: "The profile or its list of files could not be loaded. The profile may not exist, or the connection dropped. Reload the page to try again.",
  },
  "contribute.form": {
    title: "Upload form",
    body: "Fill in the course, term, instructor, type and title, then add your files or a link and confirm you may share them. A moderator checks the upload before other students can see it.",
  },
  "contribute.gate": {
    title: "Uploads not available",
    body: "Your account's role does not include sharing material, so the upload form is hidden. You can still browse the archive. An administrator can change your role.",
  },
  "contribute.loadError": {
    title: "Could not load",
    body: "Something this page needs could not be loaded, such as the course list or your upload allowance. Reload the page to try again.",
  },
  "contribute.feedback": {
    title: "Reviewer feedback",
    body: "The reason a reviewer gave when they asked for changes to this upload. Fix what they describe, then resubmit it for another review.",
  },
  "contribute.where": {
    title: "Uploading to",
    body: "The school and campus this upload will be filed under. It starts as the school on your profile.",
  },
  "contribute.change": {
    title: "Change",
    body: "Lets you choose a different campus and school for this upload. It is shown only when your account may upload for more than one school.",
  },
  "contribute.locked": {
    title: "Locked to your school",
    body: "Your school is fixed by your verified school email address, so you cannot upload to another school unless an administrator approves a school change.",
  },
  "contribute.campus": {
    title: "Campus",
    body: "The campus of the school you upload to. Choosing a different campus clears the school, course and the choices after them.",
  },
  "contribute.school": {
    title: "School",
    body: "The school the course belongs to. Choosing it loads that school's courses and instructors. Changing it clears the course, term and instructor.",
  },
  "contribute.pickDone": {
    title: "Done",
    body: "Closes the campus and school boxes and keeps the choice you made, so you can carry on with the course.",
  },
  "contribute.course": {
    title: "Course",
    body: "Search for the course by code or title, for example by typing 212. Courses you follow and those of your programme come first. If it is missing, use the request form at the bottom of the page.",
  },
  "contribute.type": {
    title: "Material type",
    body: "What kind of material this is, such as a past paper, lab manual, notes or slides. Other students use it to filter the archive.",
  },
  "contribute.term": {
    title: "Term",
    body: "The term the material is from. It is filled in with the course's latest term, and you can change it. Choose I don't know if you are unsure.",
  },
  "contribute.instructor": {
    title: "Instructor",
    body: "Who taught the course in that term. People who taught this course before are listed first. Choose Not listed or I don't know if the name is not there.",
  },
  "contribute.instructorNote": {
    title: "Instructor not listed",
    body: "You can still upload without naming an instructor. To get the instructor added to the list, send a request with the form at the bottom of this page.",
  },
  "contribute.title": {
    title: "Title",
    body: "A clear name for the file, between five and 120 characters. It is suggested from the course, type and term, and you can change it. Other students see it in search results.",
  },
  "contribute.notes": {
    title: "Notes",
    body: "Optional. Say what the file covers, such as chapters or topics worth calling out. Other students see this in the file's details.",
  },
  "contribute.tags": {
    title: "Tags",
    body: "Short keywords that help other students find the file. Choose from the list or type your own, up to five in total.",
  },
  "contribute.tag": {
    title: "Tag",
    body: "Tick it to add this tag to your upload. Once you have five tags, the others are switched off until you remove one.",
  },
  "contribute.newTags": {
    title: "Your new tags",
    body: "Tags you typed that are not in the list yet. They are created when you send the upload. Use the cross to remove one.",
  },
  "contribute.tagRemove": {
    title: "Remove tag",
    body: "Takes this tag off your upload before you send it. You can add it again later from the list, or add another tag.",
  },
  "contribute.tagInput": {
    title: "Add a tag",
    body: "Type your own tag and press Enter or type a comma to add it. A tag that already exists is matched to it. The box turns off at five tags.",
  },
  "contribute.fieldError": {
    title: "Needs fixing",
    body: "A message about what must be corrected before you can submit, such as a missing choice or a file that is not allowed. Fix it and submit again.",
  },
  "contribute.source": {
    title: "Material",
    body: "Choose whether you are uploading files from your device or sharing a link to material that is kept on another website.",
  },
  "contribute.sourceFile": {
    title: "Upload files",
    body: "Choose this to send files from your device. The accepted types and sizes are shown in the drop area.",
  },
  "contribute.sourceLink": {
    title: "Share a link",
    body: "Choose this to share a public link to material kept on another website, instead of files. Private links and Drive folders are not accepted.",
  },
  "contribute.currentFiles": {
    title: "Current files",
    body: "The files already saved with this upload. You can keep them or choose replacements. If they did not finish uploading, choose them again.",
  },
  "contribute.dropzone": {
    title: "Drop area",
    body: "Drag files here, or select it to choose them from your device. The accepted types and sizes are shown under it. A file that is already in the archive is rejected as a duplicate.",
  },
  "contribute.link": {
    title: "Material link",
    body: "A public link to the material, such as a shared file on your drive. Drive folders and private links are not accepted.",
  },
  "contribute.rights": {
    title: "Sharing rights",
    body: "You must confirm that you have permission to share the material and that it is not a live exam paper. The upload cannot be sent without it.",
  },
  "contribute.progress": {
    title: "Upload progress",
    body: "Shows what is happening now, for example files being sent. Wait for it to finish before you leave the page.",
  },
  "contribute.failure": {
    title: "Upload problem",
    body: "The upload failed, and the reason is shown. Fix it and submit again, or use Retry submission if that button is shown.",
  },
  "contribute.footer": {
    title: "Uploads left today",
    body: "How many uploads you have left today, and a reminder that every upload is reviewed before it is published. The count starts again each day.",
  },
  "contribute.submit": {
    title: "Submit for review",
    body: "Sends your upload to be scanned and then checked by a moderator. It is turned off when you have used up today's uploads.",
  },
  "contribute.resubmit": {
    title: "Resubmit for review",
    body: "Sends the changed upload back to a moderator for a new review. Your earlier files stay unless you choose new ones.",
  },
  "contribute.rules": {
    title: "Before you upload",
    body: "A few rules before you send material: pick the right course, share only what you may share, use the accepted file types and expect a review. Every file is scanned and read by a moderator.",
  },
  "contribute.quota": {
    title: "Your uploads today",
    body: "How many uploads you have left today out of your daily allowance. The allowance is set by the administrators and starts again each day.",
  },
  "contribute.recent": {
    title: "Your recent submissions",
    body: "Your latest uploads and where each one stands. Use it to check on something you sent earlier without leaving this page.",
  },
  "contribute.recentAll": {
    title: "All uploads",
    body: "Opens your profile on the My uploads tab with every upload you have made.",
  },
  "contribute.recentEmpty": {
    title: "Nothing yet",
    body: "You have not uploaded anything yet. Your first upload will show here once it is saved.",
  },
  "contribute.recentRow": {
    title: "A recent upload",
    body: "One of your recent uploads: the course code, its title and its status.",
  },
  "contribute.recentStatus": {
    title: "Upload status",
    body: "Where this upload is now, for example Draft, In review, Published or Changes requested.",
  },
  "contribute.receipt": {
    title: "Submission",
    body: "Confirms that your upload was received, or shows that it is still being finished. Under it is a summary of what you sent.",
  },
  "contribute.reference": {
    title: "Reference number",
    body: "A code that identifies this submission. Keep it if you ever need to ask a moderator about the upload.",
  },
  "contribute.summary": {
    title: "What you sent",
    body: "The title, course, files or link, and material type of this submission, as they were sent.",
  },
  "contribute.retry": {
    title: "Retry submission",
    body: "Tries again to finish sending this upload after a problem, without you filling in the form again.",
  },
  "contribute.backToForm": {
    title: "Back to form",
    body: "Leaves this failed submission and goes back to the upload form, where you can check your choices and send it again.",
  },
  "contribute.backToUploads": {
    title: "Back to my uploads",
    body: "Opens your profile on the My uploads tab, where you can follow the review of this upload.",
  },
  "contribute.another": {
    title: "Submit another file",
    body: "Clears the form so you can upload more material. The submission you just made stays in review.",
  },
  "request.form": {
    title: "Request a missing entry",
    body: "Use this when your course or instructor is not in the lists. A moderator or administrator reviews the request, and you can follow it under Requests on your profile.",
  },
  "request.summary": {
    title: "Missing a course or instructor?",
    body: "Select it to open or close the request form. It is for catalogue entries that are missing, not for files.",
  },
  "request.kind": {
    title: "What is missing",
    body: "Choose Course or Instructor. The rest of the form changes to match your choice.",
  },
  "request.name": {
    title: "Name",
    body: "The full title of the course or the full name of the instructor, written the way you want it listed.",
  },
  "request.code": {
    title: "Course code",
    body: "Optional. The official code of the course. Only letters, numbers, spaces and dashes are accepted.",
  },
  "request.details": {
    title: "Details",
    body: "Optional. Anything that helps the reviewer find the right entry, such as the school, the term or where you saw the name.",
  },
  "request.send": {
    title: "Send request",
    body: "Sends your request for review. It does not upload a file. Its status is tracked on your profile under Requests.",
  },
  "request.error": {
    title: "Request problem",
    body: "The request could not be sent, or something is missing. Read the message, fix it and try again.",
  },
  "request.saved": {
    title: "Request sent",
    body: "Your request was saved. Track its status under Requests on your profile.",
  },
  "schoolChange.form": {
    title: "Request a school change",
    body: "Use this when your school is locked to your email address but you need another one. An administrator decides, and you can follow the request under Requests on your profile.",
  },
  "schoolChange.summary": {
    title: "Request a school change",
    body: "Select it to open or close the school change form. A change is not instant: an administrator must approve it.",
  },
  "schoolChange.school": {
    title: "Requested school",
    body: "The school you want to move to. Only schools you cannot already use are listed.",
  },
  "schoolChange.reason": {
    title: "Reason for change",
    body: "Say why you need a different school. The administrator reads this before deciding, so be clear and honest.",
  },
  "schoolChange.send": {
    title: "Send request",
    body: "Sends your request to an administrator. Nothing changes until they approve it.",
  },
  "schoolChange.error": {
    title: "Request problem",
    body: "The request could not be sent, or the reason is missing. Fix it and try again.",
  },
  "schoolChange.saved": {
    title: "Request sent",
    body: "Your request is waiting for review. The link beside it opens your requests, where its status is shown.",
  },
  "profile.identity": {
    title: "Your account card",
    body: "Your photo, name, verified email and academic details in one place, with buttons for your photo and a link to your public profile.",
  },
  "profile.avatar": {
    title: "Your photo",
    body: "Your profile photo, or your initials if you have not added one. It is shown on your public profile and in the account menu.",
  },
  "profile.name": {
    title: "Your name",
    body: "Your name as saved on your profile. It is shown beside your uploads. It says New student until you have saved one.",
  },
  "profile.email": {
    title: "Your email",
    body: "The verified NUST email address of this account. It is locked, so it cannot be edited here.",
  },
  "profile.verified": {
    title: "Verified",
    body: "Confirms that your NUST email address has been checked. Uploads, bookmarks and helpful votes need a verified address.",
  },
  "profile.academic": {
    title: "Academic details",
    body: "Your programme, school, campus and batch year, as they are saved on your profile.",
  },
  "profile.incomplete": {
    title: "Profile incomplete",
    body: "Some required details are still missing. Fill in the form on this page and save it to unlock uploads, bookmarks and helpful votes.",
  },
  "profile.photoChange": {
    title: "Add or change photo",
    body: "Pick a photo from your device. Its type and size are checked first, and you see a preview while it uploads. The photo is shown on your public profile.",
  },
  "profile.photoRemove": {
    title: "Remove photo",
    body: "Deletes your profile photo, and your initials are shown again instead.",
  },
  "profile.photoStatus": {
    title: "Photo message",
    body: "Tells you which photo types are accepted, then reports progress and the result of your last change, including any error.",
  },
  "profile.publicLink": {
    title: "View public profile",
    body: "Opens the page other students see about you: your name, academic details and published files. It appears once your profile is complete.",
  },
  "profile.banner": {
    title: "Complete your details",
    body: "Your NUST email is verified, but some details are missing. Finish the form below to unlock uploads, bookmarks and helpful votes.",
  },
  "profile.student": {
    title: "Student details",
    body: "Your name, batch, campus, school and programme. They are shown on your uploads and keep your bookmarks tied to your batch. Save profile stores your changes.",
  },
  "profile.fullName": {
    title: "Full name",
    body: "Your full name. It is shown beside your uploads and on your public profile.",
  },
  "profile.emailField": {
    title: "Verified NUST email",
    body: "The address you signed up with. It is locked to your NUST account and cannot be changed here.",
  },
  "profile.batch": {
    title: "Batch",
    body: "Your four-digit admission year. Once it is saved it is locked here, so a wrong year has to be changed through a request to an administrator.",
  },
  "profile.campus": {
    title: "Campus",
    body: "The campus where you study. Choosing it limits the School list. If your school is locked by your email domain, only the matching campuses are offered.",
  },
  "profile.school": {
    title: "School",
    body: "Your school. It decides which courses you see first. If your email domain fixes it, you can only pick schools an administrator has approved for you.",
  },
  "profile.programme": {
    title: "Programme",
    body: "Your degree programme, chosen from your school's list. Type to search it. It decides which courses count as your programme's courses when you upload.",
  },
  "profile.privacy": {
    title: "Section and residence",
    body: "Optional extra details. Whether they appear on your public profile is a choice you make in Settings, under Privacy.",
  },
  "profile.section": {
    title: "Section",
    body: "Your class section, if you want to record it. It stays private unless you choose to show it in Settings.",
  },
  "profile.residence": {
    title: "Residence",
    body: "Whether you are a hostellite or a day scholar. It stays private unless you choose to show it in Settings.",
  },
  "profile.saveBar": {
    title: "Save bar",
    body: "Where you save your changes and see whether it worked. After a save, a Continue button can take you back to the page you were heading to.",
  },
  "profile.save": {
    title: "Save profile",
    body: "Saves your details. The changes apply to new uploads and to your public profile.",
  },
  "profile.saved": {
    title: "Saved message",
    body: "Confirms that your profile was saved. It stays empty until you press Save profile and the save works.",
  },
  "profile.continue": {
    title: "Continue",
    body: "Takes you on to the page you were heading to before you were asked to complete your profile. It appears after a successful save.",
  },
  "profile.error": {
    title: "Problem",
    body: "Something went wrong, such as your profile failing to load or save. Read the message and try again, or reload the page.",
  },
  "profile.library": {
    title: "Saved and submitted",
    body: "Everything you have saved or sent: bookmarks, uploads, requests and followed courses. Use the tabs to switch between them.",
  },
  "profile.tabs": {
    title: "Library tabs",
    body: "Four tabs for bookmarks, uploads, requests and course follows. You can also move between them with the arrow keys.",
  },
  "profile.tabBookmarks": {
    title: "Saved bookmarks",
    body: "Files you saved for later. Select one to open its details, or take it off the list.",
  },
  "profile.tabUploads": {
    title: "My uploads",
    body: "Every upload you have made, with its status and review progress. Drafts and uploads that need changes can be edited from here.",
  },
  "profile.tabRequests": {
    title: "Requests",
    body: "Requests you have sent, such as missing courses or instructors, school changes and admission year changes, and whether each was accepted.",
  },
  "profile.tabFollows": {
    title: "Course follows",
    body: "The courses you follow. New files in them show up on your dashboard, and you can open any of them from here.",
  },
  "profile.tabCount": {
    title: "How many",
    body: "The number of items in this tab. It appears once the list has loaded and its total is known.",
  },
  "profile.bookmarkRow": {
    title: "A bookmark",
    body: "A file you saved: its course and type, its title, the course name and the date you saved it. Select the row to open the file's details.",
  },
  "profile.bookmarkTitle": {
    title: "File title",
    body: "Opens the details of this bookmarked file, where you can read about it and download it.",
  },
  "profile.savedDate": {
    title: "Saved date",
    body: "The day you bookmarked this file, so you can tell your older bookmarks from the newer ones.",
  },
  "profile.bookmarkRemove": {
    title: "Remove bookmark",
    body: "Takes this file off your bookmarks. The file itself stays in the archive. It only shows if your account may remove bookmarks.",
  },
  "profile.uploadRow": {
    title: "An upload",
    body: "One of your uploads, with its course, type, status, title and reference number. Select the row, or View status, to see how far its review has got.",
  },
  "profile.uploadBadge": {
    title: "Upload status",
    body: "Where the upload is now, for example Draft, Processing, In review, Published or Changes requested. On hold, not published means a moderator must check it first.",
  },
  "profile.uploadUpdated": {
    title: "Last update",
    body: "When this upload last changed, followed by its reference number, which identifies the upload.",
  },
  "profile.uploadRef": {
    title: "Reference number",
    body: "A code that identifies this upload. Quote it if you ever need to ask a moderator about the file.",
  },
  "profile.uploadDraft": {
    title: "Draft",
    body: "This upload is saved but not sent, so reviewers cannot see it yet. Finish the upload to send it for review.",
  },
  "profile.viewStatus": {
    title: "View status",
    body: "Shows or hides the checks this file goes through, with the step it has reached so far.",
  },
  "profile.finishUpload": {
    title: "Finish upload",
    body: "Opens the upload form with this draft filled in, so you can complete it and send it for review.",
  },
  "profile.editUpload": {
    title: "Edit upload",
    body: "Opens the upload form with this upload filled in, so you can make the changes the reviewer asked for and send it again.",
  },
  "profile.deleteDraft": {
    title: "Delete draft",
    body: "Asks you to confirm, then deletes this draft and its files. Only drafts can be deleted, not uploads that were already sent.",
  },
  "profile.confirmDelete": {
    title: "Delete this draft?",
    body: "A question to make sure you want to delete this draft and its files. Nothing is deleted until you confirm.",
  },
  "profile.confirmDeleteButton": {
    title: "Confirm deletion",
    body: "Deletes this draft and its files. Use Cancel instead if you have changed your mind.",
  },
  "profile.cancelDelete": {
    title: "Cancel",
    body: "Keeps the draft and closes the question, so nothing is deleted and you can carry on editing it.",
  },
  "profile.supportRow": {
    title: "A support request",
    body: "A request to an administrator, such as a school change or an admission year change, with its reason, the date and the answer.",
  },
  "profile.supportBadge": {
    title: "Request status",
    body: "Waiting for an administrator, approved, or not accepted. A reviewer's reason is shown under the request when there is one.",
  },
  "profile.requestRow": {
    title: "A catalogue request",
    body: "A course or instructor you asked to be added, with its code if you gave one, the date, your details and its status.",
  },
  "profile.requestBadge": {
    title: "Request status",
    body: "Awaiting moderator review, awaiting administrator review, approved or rejected.",
  },
  "profile.requestReason": {
    title: "Your reason",
    body: "The reason or details you gave when you sent the request, shown so you remember what you asked for.",
  },
  "profile.reviewNote": {
    title: "Reviewer's note",
    body: "The reason the reviewer gave with their decision on this request. Read it before you send a new request.",
  },
  "profile.followRow": {
    title: "A followed course",
    body: "A course you follow: its code, school, title and the date you started following it. New files in it appear on your dashboard.",
  },
  "profile.followLink": {
    title: "Course page",
    body: "Opens this course's page, where you can see its files or stop following it.",
  },
  "profile.empty": {
    title: "Nothing here yet",
    body: "This list is empty. Bookmarks, uploads, requests and followed courses appear in their tabs once you have some.",
  },
  "settings.nav": {
    title: "Settings sections",
    body: "Jumps to a part of this page: notifications, privacy, account, school and uploads. The one nearest the top of the screen is highlighted.",
  },
  "settings.navNotifications": {
    title: "Notifications",
    body: "Jumps to the email settings, where you decide whether NustVerse emails you about your uploads.",
  },
  "settings.navPrivacy": {
    title: "Privacy",
    body: "Jumps to the settings that decide what other students see on your public profile.",
  },
  "settings.navAccount": {
    title: "Account",
    body: "Jumps to your sign-in details, with the buttons to change your password and to sign out.",
  },
  "settings.navSchool": {
    title: "School",
    body: "Jumps to your current school and, if it is locked, the form to ask for a different one.",
  },
  "settings.navUploads": {
    title: "Uploads",
    body: "Jumps to today's upload allowance, which shows how many uploads you have used.",
  },
  "settings.error": {
    title: "Problem",
    body: "Part of this page could not be loaded or saved. Read the message, and reload the page if it does not go away.",
  },
  "settings.status": {
    title: "Status message",
    body: "Tells you the result of your last action here: saving, saved, or what went wrong. Email and privacy choices are saved as soon as you make them.",
  },
  "settings.notifications": {
    title: "Email notifications",
    body: "Choose whether NustVerse emails you, and to which verified address. A choice is saved as soon as you make it. Everything else stays in your notifications inbox.",
  },
  "settings.emailSwitch": {
    title: "Email me about my uploads",
    body: "Turn it on to get an email when a reviewer asks for changes or does not accept something you shared. Everything else stays in your notifications inbox.",
  },
  "settings.emailTo": {
    title: "Send email to",
    body: "Shown when several of your addresses open this account. Pick the verified address that should receive email. It is turned off while emails are off.",
  },
  "settings.unverified": {
    title: "Not verified",
    body: "This address cannot receive email yet. Verify it under Account first, then come back and choose it here.",
  },
  "settings.openNotifications": {
    title: "Open notifications",
    body: "Opens your notifications inbox, where all messages from NustVerse are listed.",
  },
  "settings.privacy": {
    title: "Privacy",
    body: "Choose what other students see on your public profile. Section and residence are shown only if you switch them on. You need a completed profile to change them.",
  },
  "settings.showSection": {
    title: "Show my section",
    body: "Switch it on to show your section on your public profile. It is hidden until you do. You can add or change the section itself on your profile.",
  },
  "settings.showResidence": {
    title: "Show my residence",
    body: "Switch it on to show on your public profile whether you are a hostellite or a day scholar. It is hidden until you do.",
  },
  "settings.publicProfile": {
    title: "View your public profile",
    body: "Opens the page other students see about you, so you can check what is shown.",
  },
  "settings.account": {
    title: "Account",
    body: "Your sign-in details: the NUST email addresses that open this account, and buttons to change your password or sign out.",
  },
  "settings.emails": {
    title: "Your NUST emails",
    body: "The NUST email addresses that open this account. A verified address shows a tick. Verify any other one before you use it.",
  },
  "settings.verified": {
    title: "Verified",
    body: "This address has been checked, so you can use it to sign in and to receive email from NustVerse.",
  },
  "settings.verifyAddress": {
    title: "Verify",
    body: "Emails a link to this address. Open it and choose a password for that address, and then you can use it to sign in.",
  },
  "settings.changePassword": {
    title: "Change password",
    body: "Emails you a link for setting a new password. It goes to the address you read mail at. Nothing changes until you open the link.",
  },
  "settings.signOut": {
    title: "Sign out",
    body: "Ends your session on this device and takes you to the home page. You will need to sign in again.",
  },
  "settings.school": {
    title: "School",
    body: "The school your account belongs to. It decides which courses you see first. If your email domain locks it, you can ask an administrator for a change.",
  },
  "settings.currentSchool": {
    title: "Current school",
    body: "The school and campus saved on your account. It says Not set yet until you choose one on your profile.",
  },
  "settings.schoolNote": {
    title: "School not locked",
    body: "Your school is not locked to your email domain, so you can change it yourself on your profile page.",
  },
  "settings.uploads": {
    title: "Upload allowance",
    body: "How many uploads you have made today out of your daily allowance. The count starts again each day.",
  },
  "settings.quotaCount": {
    title: "Used today",
    body: "The number of uploads you have used today, out of your daily allowance.",
  },
  "settings.quotaLeft": {
    title: "Left today",
    body: "How many uploads you can still make today. The count starts again each day.",
  },
  "settings.quotaBar": {
    title: "Allowance bar",
    body: "A bar that fills as you use your daily allowance. When it is full you cannot start a new upload until the next day.",
  },
  "settings.shareLink": {
    title: "Share material",
    body: "Opens the upload form. It only appears if your account is allowed to upload.",
  },
  "inbox.list": {
    title: "Notifications",
    body: "Your inbox of messages from NustVerse, such as review decisions on your uploads and new files in courses you follow. Selecting a message opens what it is about and marks it as read.",
  },
  "inbox.markAll": {
    title: "Mark all as read",
    body: "Marks every notification as read in one go. It is turned off when you have nothing unread.",
  },
  "inbox.filters": {
    title: "Filters",
    body: "Narrow the list to unread messages, updates on your uploads or new files in your followed courses. They only filter the messages loaded so far.",
  },
  "inbox.filterAll": {
    title: "All",
    body: "Shows every notification that has been loaded so far, with no filter applied. It is the default view.",
  },
  "inbox.filterUnread": {
    title: "Unread",
    body: "Shows only the notifications you have not opened yet, so you can see what is new at a glance.",
  },
  "inbox.filterUploads": {
    title: "My uploads",
    body: "Shows only updates on your uploads, such as a file being published or a reviewer asking for changes.",
  },
  "inbox.filterCourses": {
    title: "New in my courses",
    body: "Shows only messages about new material in the courses you follow, not the ones about your own uploads.",
  },
  "inbox.group": {
    title: "Time group",
    body: "Notifications are grouped by when they arrived: today, yesterday, earlier this week and older.",
  },
  "inbox.row": {
    title: "A notification",
    body: "One message. Select it to mark it as read and open what it is about, such as the file or the course. A dot marks messages you have not opened.",
  },
  "inbox.icon": {
    title: "Message type icon",
    body: "The picture shows what kind of message it is: a file published, changes requested, a file not accepted, new material in a course, or something else.",
  },
  "inbox.meta": {
    title: "Message detail",
    body: "Extra detail for this message, such as the course or file it concerns, shown under the main sentence.",
  },
  "inbox.when": {
    title: "When",
    body: "How long ago the message arrived, for example a few minutes ago or yesterday.",
  },
  "inbox.unreadDot": {
    title: "Unread",
    body: "A dot means you have not opened this message yet. It goes away once you open it or mark everything as read.",
  },
  "inbox.empty": {
    title: "Nothing to show",
    body: "No messages match the filter you chose. Messages appear when an upload is reviewed or a course you follow gets new material.",
  },
  "inbox.error": {
    title: "Could not load",
    body: "Your notifications could not be loaded or updated, for example because of a lost connection. Reload the page to try again.",
  },
  "inbox.more": {
    title: "Load older notifications",
    body: "Fetches the next page of older messages and adds them to the list. It disappears when there are no more.",
  },
  "inbox.week": {
    title: "This week",
    body: "A count of your notifications since Monday. It uses only the messages loaded so far, so older ones are not included.",
  },
  "inbox.weekPublished": {
    title: "Uploads published",
    body: "How many of your uploads were published this week, counted from your notifications.",
  },
  "inbox.weekChanges": {
    title: "Changes requested",
    body: "How many times a reviewer asked you for changes to an upload this week, counted from your notifications.",
  },
  "inbox.weekFiles": {
    title: "New files in your courses",
    body: "How many of this week's notifications told you about new files in courses you follow.",
  },
  "inbox.email": {
    title: "Email notifications",
    body: "Shows whether NustVerse emails you about your uploads. The switch itself is on the Settings page.",
  },
  "inbox.emailState": {
    title: "Email state",
    body: "Says whether emails are on or off. Unknown means your preference has not loaded yet.",
  },
  "inbox.emailLink": {
    title: "Change in settings",
    body: "Opens Settings, where you can turn emails on or off and choose which verified address receives them.",
  },
};
