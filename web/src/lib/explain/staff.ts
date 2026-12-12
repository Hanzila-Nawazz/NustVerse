import type { Explanation } from "./index";

/** Review and administration. */
export const staff: Record<string, Explanation> = {
  // Shared parts of every staff page.
  "staff.title": {
    title: "Where you are",
    body: "Shows whether you are in the Review or the Administration area and which page is open. The tabs beside and below it move between the pages your role allows.",
  },
  "staff.no-access": {
    title: "No access to this area",
    body: "Your account is signed in but its role does not open this area, or it is still being checked. Ask an administrator to give you a role if you need to work here.",
  },
  "staff.pagination": {
    title: "Pages of the list",
    body: "Long lists are split into pages. It shows the page you are on and, when known, how many entries there are in total. It only appears when there is more than one page.",
  },
  "staff.page-prev": {
    title: "Previous page",
    body: "Goes back one page in this list. It is switched off on the first page. It changes only what you see, not the data.",
  },
  "staff.page-next": {
    title: "Next page",
    body: "Goes forward one page in this list. It is switched off when there are no more entries. It changes only what you see, not the data.",
  },
  "staff.retry": {
    title: "Try again",
    body: "Loads the list again after a failure. If several parts of the card failed, all of them are loaded again. Nothing is changed on the server.",
  },
  "staff.clear-filters": {
    title: "Clear filters",
    body: "Puts every filter above the list back to its starting value and shows the first page again. It appears only while a filter is changed. It does not change any data.",
  },
  "staff.drawer": {
    title: "Side panel",
    body: "A panel for one entry, opened over the page. Nothing in it is saved until you press its save button. Close it with the cross, the Escape key or by clicking outside it.",
  },
  "staff.drawer-close": {
    title: "Close panel",
    body: "Closes the side panel and returns to the list. Anything you typed in the panel and did not save is lost.",
  },
  "staff.reason": {
    title: "Reason",
    body: "Say why you are making this change. Some actions will not go through without it. It is sent with the change and kept so that other staff can read it later.",
  },
  "staff.submit": {
    title: "Save",
    body: "Sends the change with your reason. For some actions you are asked to confirm first. If someone else changed the entry while you had this form open, the save is refused and you must open it again.",
  },
  "staff.confirm-box": {
    title: "Confirm the action",
    body: "This action needs a second click. Nothing has been saved yet. Press Confirm to carry it out, or Cancel to go back to the form and change your answer.",
  },
  "staff.confirm": {
    title: "Confirm",
    body: "Carries out the action you chose, with the reason you wrote. After this it is saved and other staff can see it.",
  },
  "staff.confirm-cancel": {
    title: "Cancel",
    body: "Goes back to the form without saving anything. You can change your answer and submit again.",
  },

  // Review area: tabs.
  "review.nav.queue": {
    title: "Resource queue",
    body: "Uploads waiting for a decision, oldest first. Moderators see the programmes they were given. Open a resource to check its files and automatic checks, then approve it or send it back.",
  },
  "review.nav.catalogue": {
    title: "Catalogue requests",
    body: "Requests from students for a missing course, instructor, term or resource type. A moderator checks the request and sends it on. An administrator makes the final decision.",
  },
  "review.nav.reports": {
    title: "Reports",
    body: "Published resources that students have reported, with the most reported first. Open one to look at it, or dismiss the reports when the resource is fine.",
  },

  // Review area: shared filter.
  "review.programme-scope": {
    title: "Programme scope",
    body: "Shows only entries that belong to one programme. The list offers the programmes you may work on, which for a moderator are the ones an administrator gave them. Leave it empty to see all of them.",
  },

  // Review area: resource queue.
  "review.queue": {
    title: "Resources waiting for review",
    body: "Uploads that have not been decided yet, oldest first. A moderator sees only uploads from their own programmes, and only until they become escalated. Open a row to review the resource.",
  },
  "review.queue-escalated": {
    title: "Escalated moderation",
    body: "Uploads that waited longer than the escalation time set in Runtime settings. Moderators no longer see them. Only an administrator can open and decide them.",
  },
  "review.queue-status": {
    title: "Queue status filter",
    body: "Pending review lists every upload waiting for a decision. The flagged choice keeps only the ones the automatic content check marked, so you can look at the risky ones first.",
  },
  "review.queue-escalation": {
    title: "Escalation filter",
    body: "Shows every waiting upload, only those that are not escalated, or only those that waited too long. Administrators see this filter. Moderators never see escalated uploads.",
  },
  "review.own-note": {
    title: "Your own uploads",
    body: "One of the uploads in this list is yours. You cannot approve or reject your own upload, so another moderator or an administrator has to decide it.",
  },
  "review.col-resource": {
    title: "Resource",
    body: "The title of the upload. Click it, or anywhere on the row, to open the review page with its files, checks and decision form.",
  },
  "review.col-course": {
    title: "Course",
    body: "The course code and title the upload was filed under. The programme scope filter uses the course to decide which uploads belong to a programme.",
  },
  "review.col-uploader": {
    title: "Submitted by",
    body: "The student who sent in this upload. If it is you, the row is marked as your upload and you cannot decide it.",
  },
  "review.col-status": {
    title: "Status",
    body: "Shows the state of the upload and any marks on it, such as your own upload, escalated or flagged by the automatic checks. Several marks can appear together.",
  },
  "review.col-waiting": {
    title: "Waiting since",
    body: "When the upload entered the queue, in Pakistan time. The queue is sorted by this, oldest first. Waiting for too long escalates it to the administrators.",
  },
  "review.status-pending": {
    title: "Pending review",
    body: "The upload is private and waiting for a moderator or administrator to approve it, send it back for changes or reject it. Students cannot see it yet.",
  },
  "review.own-upload": {
    title: "Your upload",
    body: "You sent in this resource yourself. To keep reviews fair, you cannot decide it. Another moderator or an administrator has to do it.",
  },
  "review.escalated-dot": {
    title: "Escalated",
    body: "This upload waited longer than the escalation time in Runtime settings. It is now handled by administrators only, and moderators can no longer open it.",
  },
  "review.flagged": {
    title: "Flagged by the content check",
    body: "The automatic check found abusive language or nudity above its limit. The upload is held privately and can only be approved or rejected. The reason is shown next to the mark.",
  },

  // Review area: catalogue requests.
  "review.catalogue": {
    title: "Catalogue requests",
    body: "Students ask here for a course, instructor, term or resource type that is missing. Waiting requests come first. A moderator can only send a request on to an administrator. An administrator decides it.",
  },
  "review.cat-type": {
    title: "Request type filter",
    body: "Shows only requests for one kind of entry: a course, an instructor, a term or a resource type. Choose All types to see every kind.",
  },
  "review.cat-stage": {
    title: "Stage filter",
    body: "Shows requests at one stage. Pending moderator is waiting for a first check. Pending administrator is waiting for the final decision. Approved and rejected are finished.",
  },
  "review.cat-col-request": {
    title: "Request",
    body: "The name, and the code for a course, that the student asked for. Click the row to read the details and decide.",
  },
  "review.cat-col-type": {
    title: "Request type",
    body: "What kind of entry the student wants added: a course, an instructor, a term or a resource type.",
  },
  "review.cat-col-programme": {
    title: "Programme",
    body: "The programme the student named when they sent the request. It decides which moderators can see it. It reads Unspecified when none was given.",
  },
  "review.cat-col-stage": {
    title: "Stage",
    body: "Where the request is. Pending moderator waits for a first check. Pending administrator was sent on and waits for the final decision. Approved and rejected are finished.",
  },
  "review.cat-col-decided": {
    title: "Decided",
    body: "Who handled the request last and when. It reads Waiting while nobody has handled it, and for requests that wait for an administrator after a moderator sent them on.",
  },
  "review.cat-col-action": {
    title: "Action",
    body: "Opens the request. The button says Review when you can still act on it and View when you can only read it, for example when it is your own request.",
  },
  "review.cat-details": {
    title: "Request details",
    body: "What the student asked for, who sent it and when, and any notes they added. After a decision it also shows who decided and the reason that was given.",
  },
  "review.cat-decision": {
    title: "Decision",
    body: "Approve adds the entry or links the request to one that already exists. Reject closes the request and needs a reason. Administrators can decide at either stage. This choice is for administrators only.",
  },
  "review.cat-entry": {
    title: "Catalogue entry to use",
    body: "Choose Add as new to create the entry, or pick one that is already listed so the request points to it. A matching entry is suggested first. This avoids duplicate courses and names.",
  },
  "review.cat-new-name": {
    title: "Name of the new entry",
    body: "The name the new entry will have in the catalogue. It starts with the student's wording, so correct any spelling before you approve. Everyone who browses will see this name.",
  },
  "review.cat-new-code": {
    title: "Course code",
    body: "The code the new course will have, for example the letters and numbers students search for. Only letters, numbers, spaces and hyphens are accepted. It starts with the student's code.",
  },
  "review.cat-season": {
    title: "Season",
    body: "The season of the new term: Spring, Summer, Fall or Winter. It starts with the season found in the student's text when there is one.",
  },
  "review.cat-year": {
    title: "Year",
    body: "The year of the new term, as four digits. It starts with the year found in the student's text when there is one.",
  },
  "review.cat-send": {
    title: "Send to administrator",
    body: "Passes the request to an administrator for the final decision. A moderator can only send on another student's request and can never approve, reject or act on their own. It cannot be taken back.",
  },
  "review.cat-approve": {
    title: "Approve the request",
    body: "Approves the request. The entry is added or linked as you chose. If the same entry already exists, the save is refused and you should pick it from the list.",
  },
  "review.cat-reject": {
    title: "Reject the request",
    body: "Closes the request without adding anything. A reason is required and you are asked to confirm first. The student can send a new request if they still need the entry.",
  },

  // Review area: reports.
  "review.reports": {
    title: "Reported resources",
    body: "Published resources that students reported and nobody has settled yet, most reports first. Your own uploads are left out. What you see follows your programme scope.",
  },
  "review.rep-col-resource": {
    title: "Resource",
    body: "The title of the reported resource and its course. Click the row to open it and read the reports before you decide anything.",
  },
  "review.rep-col-programme": {
    title: "Programme",
    body: "The programmes that include the course of this resource. When there are several, the first is shown with a count and the full list appears when you point at it.",
  },
  "review.rep-col-reports": {
    title: "Reports",
    body: "How many students reported this resource and have not been answered yet. A resource can be hidden automatically when this reaches the limit set in Runtime settings.",
  },
  "review.rep-col-reason": {
    title: "Latest reason",
    body: "The most recent report: its category, the details the student wrote and the time. Open the resource to read all of its reports.",
  },
  "review.rep-col-status": {
    title: "Status",
    body: "Whether the reported resource is still published or has been hidden, for example by the automatic limit or by a moderator.",
  },
  "review.rep-col-action": {
    title: "Action",
    body: "Review opens the resource page. Dismiss closes its open reports. Dismiss is shown only if your role may make review decisions.",
  },
  "review.rep-review": {
    title: "Review the resource",
    body: "Opens the review page of the reported resource, where you can read each report and hide or archive it. It changes nothing by itself.",
  },
  "review.rep-dismiss": {
    title: "Dismiss reports",
    body: "Use this when the resource is fine. Its open reports are closed with your reason and it stays as it is. The report count starts again from zero if students report it later.",
  },
  "review.rep-dismiss-note": {
    title: "What dismissing does",
    body: "The resource keeps its present status. Every open report on it is marked as resolved with the reason you give. You are asked to confirm before it is saved.",
  },
  "review.rep-dismiss-save": {
    title: "Dismiss reports",
    body: "Closes all open reports on this resource with your reason, after you confirm. The resource is not changed. A reason of a few words is needed.",
  },
  "review.hidden-link": {
    title: "Hidden and archived",
    body: "Opens the list of resources that students cannot see. Administrators can restore them there or remove them for good.",
  },

  // Review area: one resource.
  "review.back": {
    title: "Back to queue",
    body: "Returns to the list of resources waiting for review. Nothing on this page is saved by leaving it.",
  },
  "review.res-card": {
    title: "Resource details",
    body: "What the uploader entered: the course, type, term, instructor, description and tags, with the revision number. The status beside the title shows where the resource stands.",
  },
  "review.res-status": {
    title: "Resource status",
    body: "Shows the state of the resource, for example pending review, published, hidden or archived, and whether it is escalated or your own upload. Only published resources are visible to students.",
  },
  "review.res-course": {
    title: "Course",
    body: "The course code and title, with the school, that the uploader filed the resource under.",
  },
  "review.res-uploader": {
    title: "Submitted by",
    body: "The student who sent in the resource, with their year tag when they have one.",
  },
  "review.res-type": {
    title: "Type",
    body: "What kind of material it is, for example a past paper or lecture notes. The uploader chose it.",
  },
  "review.res-term": {
    title: "Term and instructor",
    body: "The term and instructor the uploader linked the resource to. It reads Unknown when they left it out.",
  },
  "review.res-revision": {
    title: "Revision",
    body: "How many times the upload has been sent in, and when it was last updated. A higher number means the uploader sent a new version.",
  },
  "review.res-waiting": {
    title: "Waiting since",
    body: "When this resource entered the review queue. The queue and the escalation time both count from this moment.",
  },
  "review.res-description": {
    title: "Description",
    body: "The text the uploader wrote to explain what the files contain. Check that it matches the files.",
  },
  "review.res-tags": {
    title: "Tags",
    body: "Short labels the uploader added to help students find the resource in search. Check that they fit the files.",
  },
  "review.res-link": {
    title: "Submitted link",
    body: "The web address the uploader sent in. It opens in a new tab on another site, so take care before you trust it.",
  },
  "review.checks": {
    title: "Files and automated checks",
    body: "What the system found out about this upload without a person: the content check, similar existing resources, and for each file its scan results and extracted text. Use it to decide faster.",
  },
  "review.check-result": {
    title: "Content check result",
    body: "Passed means neither the abusive language score nor the nudity score reached its limit. Flagged means at least one did, and the reason is written next to it.",
  },
  "review.check-meta": {
    title: "Check time and provider",
    body: "When the content check ran and which service did the checking. Scores are only as good as that service.",
  },
  "review.check-text": {
    title: "Abusive language score",
    body: "The score is how likely the text is to be abusive, from 0 to 100 per cent. The upload is held when it reaches the limit set in Runtime settings. A score near the limit deserves a look.",
  },
  "review.check-image": {
    title: "Nudity score",
    body: "The score is how likely the images are to show nudity, from 0 to 100 per cent. The upload is held when it reaches the limit set in Runtime settings. A score near the limit deserves a look.",
  },
  "review.check-hold": {
    title: "Held upload",
    body: "The automatic check held this upload, so nobody else can see it. Look at the files, then approve it if the check was wrong or reject it with a reason. Asking for changes is not possible.",
  },
  "review.check-none": {
    title: "No content check recorded",
    body: "The system has no content check result for this upload, for example because it ran before checks existed. Decide by looking at the files yourself.",
  },
  "review.duplicates": {
    title: "Possible duplicates",
    body: "Other resources that look like this one, found by comparing titles inside the same course. The percentage shows how alike they are. Open one to compare before you approve.",
  },
  "review.duplicate-row": {
    title: "Similar resource",
    body: "A resource with a title close to this one. A higher percentage means the titles are more alike. It is a hint only: titles can match while the files differ.",
  },
  "review.file": {
    title: "Uploaded file",
    body: "One file of this upload with its name, size and number of pages the system could read. The scan results and any preview are below the name.",
  },
  "review.file-check": {
    title: "File check",
    body: "Whether the system confirmed that the file really is the type it claims to be and could be read. Passed is good. Anything else means a problem with the file.",
  },
  "review.antivirus": {
    title: "Antivirus",
    body: "The result of the virus scan of this file. Clean is good. Infected means the file must never be approved.",
  },
  "review.file-dup": {
    title: "Matched an existing file",
    body: "The system found the same file already stored in the archive. It was probably uploaded before, so check that this is not a copy before you approve it.",
  },
  "review.extracted": {
    title: "Extracted text",
    body: "A part of the text the system read from the file. Use it to see what the file contains without opening it. Scanned pages without text may show nothing.",
  },
  "review.file-preview": {
    title: "Preview or download link",
    body: "For an upload under review, this loads a short-lived preview of a PDF or picture. For a published resource it makes a download link. Each preview is recorded in the history.",
  },
  "review.file-locked": {
    title: "File access unavailable",
    body: "The file cannot be opened from here, because its type cannot be previewed, it has not passed the checks, it is your own upload, or the resource is in a state without file access.",
  },
  "review.history": {
    title: "Moderation history",
    body: "Every decision and preview on this resource, newest first, with who did it, the reason given and when. It is a record, not something you can edit here.",
  },
  "review.hist-action": {
    title: "Action",
    body: "What was done to the resource, for example approved, rejected, hidden or previewed.",
  },
  "review.hist-reviewer": {
    title: "Reviewer",
    body: "The person who did it. System means the platform acted by itself, for example an automatic hide after too many reports.",
  },
  "review.hist-reason": {
    title: "Reason",
    body: "The reason the reviewer gave. It reads None recorded when the action did not need one.",
  },
  "review.hist-when": {
    title: "When",
    body: "The date and time of the action in Pakistan time. The newest action is at the top of the list.",
  },
  "review.decision": {
    title: "Review decision",
    body: "Where you decide this resource. The choices depend on its status. After you save, the resource moves to its new status. You cannot decide your own upload.",
  },
  "review.decision-select": {
    title: "Decision",
    body: "Approve publishes the resource. Request changes sends it back to the uploader. Reject refuses it. Both need a reason. A held upload can only be approved or rejected. Published ones can be hidden or archived.",
  },
  "review.decision-save": {
    title: "Save decision",
    body: "Applies the decision you chose. Reject, Hide and Archive ask you to confirm first. If someone else changed the resource while this page was open, the save may be refused. Reload and look again.",
  },
  "review.remove": {
    title: "Remove permanently",
    body: "Starts the permanent removal of this hidden or archived resource. It only asks for a reason and a confirmation here. After you confirm it is deleted and cannot be restored.",
  },
  "review.remove-save": {
    title: "Remove for good",
    body: "Deletes the resource and its record for good, after you confirm. It cannot be undone. Use it only for material that must never come back.",
  },
  "review.res-reports": {
    title: "Reports from students",
    body: "Every report students filed on this resource, with their name and the time. The number in the heading counts them. Use them to decide whether to hide or archive it.",
  },
  "review.res-report-row": {
    title: "One report",
    body: "Who reported the resource and when, with the category they chose and any details they wrote. Older reports may show only plain text.",
  },
  "review.report-category": {
    title: "Report category",
    body: "The kind of problem the student picked, for example wrong course, duplicate, broken file or link, copyright, inappropriate or other.",
  },

  // Administration: groups and sections.
  "admin.group.overview": {
    title: "Overview",
    body: "The first page of the administration area. It shows what needs attention and the main figures, and it links to every other section you may open.",
  },
  "admin.group.catalogue": {
    title: "Catalogue",
    body: "The lists that describe the university: campuses, schools, programmes, courses, offerings, instructors, terms, tags, resource types and email domains. Students choose from these when they upload.",
  },
  "admin.group.people": {
    title: "People",
    body: "Accounts, roles and support requests. Use it to find a student, suspend an account, give someone a role or answer a request for help.",
  },
  "admin.group.moderation": {
    title: "Moderation",
    body: "Work that reached the administrators: uploads that waited too long, resources that are hidden or archived, and requests for new catalogue entries.",
  },
  "admin.group.settings": {
    title: "Settings",
    body: "Platform settings that apply without a new release, the record of every staff action, and the searches that found nothing.",
  },
  "admin.section.overview": {
    title: "Overview",
    body: "Shows what needs attention, the number of people and resources, and a tile for every section. It is the best place to start a session.",
  },
  "admin.section.campuses": {
    title: "Campuses",
    body: "The university campuses. Every school belongs to one campus. Add a campus here, edit it or switch it off.",
  },
  "admin.section.schools": {
    title: "Schools",
    body: "The schools of the university, each on one campus, with a short abbreviation. Programmes, courses and email domains refer to a school.",
  },
  "admin.section.programmes": {
    title: "Programmes",
    body: "The degree programmes of each school, with their length in years. Moderators are given programmes to review, and students are placed in one.",
  },
  "admin.section.courses": {
    title: "Courses",
    body: "Every course with its code and title. Students find resources by course. A course is linked to the programmes that teach it and can have other names.",
  },
  "admin.section.offerings": {
    title: "Course offerings",
    body: "A course given in a certain term by a certain instructor. Resources are filed under an offering. Two entries that mean the same thing can be merged.",
  },
  "admin.section.instructors": {
    title: "Instructors",
    body: "The teachers students can pick when they upload. Each can be linked to the schools where they teach. Students may also ask for a missing one.",
  },
  "admin.section.terms": {
    title: "Terms",
    body: "The seasons and years of teaching, such as Fall 2025. Offerings and uploads refer to a term.",
  },
  "admin.section.tags": {
    title: "Tags",
    body: "Short labels attached to resources to make them easier to find. Students can create them while uploading, and you can tidy the list here.",
  },
  "admin.section.resource-types": {
    title: "Resource types",
    body: "The kinds of material students can upload, such as past papers or notes. Each has a name and a description that helps students choose.",
  },
  "admin.section.domains": {
    title: "Email domains",
    body: "The email domains that may sign up. A student whose address ends in a listed domain can create an account, and a domain can be tied to one school.",
  },
  "admin.section.users": {
    title: "Users",
    body: "Everyone with an account. Search and filter, then open a person to suspend them, change their roles or set the programmes a moderator may review.",
  },
  "admin.section.roles": {
    title: "Roles",
    body: "The built-in roles and any custom roles, with what each may do. Built-in roles are fixed. Custom roles choose a permission for each area.",
  },
  "admin.section.support": {
    title: "Support requests",
    body: "Requests from students for help that only staff can give, such as a corrected admission year or a change of school. Waiting ones come first.",
  },
  "admin.section.escalated": {
    title: "Escalated moderation",
    body: "Uploads that waited so long that only administrators may decide them now. Open one to review it like any other upload.",
  },
  "admin.section.hidden": {
    title: "Hidden and archived",
    body: "Resources that students cannot see any more. Open one to restore it, or to remove it permanently when it must never return.",
  },
  "admin.section.settings": {
    title: "Runtime settings",
    body: "Limits and switches of the platform, such as upload limits and email times. Changes apply at once without a new release and are written to the audit log.",
  },
  "admin.section.audit": {
    title: "Audit logs",
    body: "The record of what staff did and when, newest first. Use it to find out who changed something and why. Entries cannot be edited here.",
  },
  "admin.section.no-result-queries": {
    title: "No-result search queries",
    body: "Searches by students that found nothing. They hint at courses or names that are missing from the catalogue. Recording must be switched on in Runtime settings.",
  },
  "admin.no-section": {
    title: "Section not available",
    body: "Your role does not include this section, so nothing is shown. Open one of the other sections, or ask an administrator to change your role.",
  },

  // Administration: overview.
  "admin.overview.attention": {
    title: "Needs attention",
    body: "Counts of open work across the platform. Each row opens the place where you can deal with it. A grey zero means nothing is waiting there.",
  },
  "admin.attention.queue": {
    title: "Resources waiting for review",
    body: "How many uploads wait for a decision at this moment. The link opens the review queue.",
  },
  "admin.attention.support": {
    title: "Support requests",
    body: "How many requests for help have not been answered. The link opens the support requests.",
  },
  "admin.attention.catalogue": {
    title: "Catalogue requests",
    body: "How many requests for new catalogue entries are open, both those waiting for a moderator and those waiting for an administrator. The link opens the list.",
  },
  "admin.attention.hidden": {
    title: "Hidden and archived",
    body: "How many resources are hidden or archived at this moment. This is a stock, not work to clear. The link opens the list.",
  },
  "admin.overview.people": {
    title: "People",
    body: "The number of accounts, split into all, verified and active ones, and suspended ones. Use it for a quick feel of how the community is growing.",
  },
  "admin.people.total": {
    title: "Total accounts",
    body: "Every account that exists, whether it is verified, active or suspended. It is the total of all people on NustVerse.",
  },
  "admin.people.verified": {
    title: "Verified accounts",
    body: "Accounts that confirmed their email address and are not suspended. This is the number of people who can use the site now.",
  },
  "admin.people.suspended": {
    title: "Suspended accounts",
    body: "Accounts that staff switched off. They cannot use the site until someone unsuspends them in Users.",
  },
  "admin.overview.content": {
    title: "Content",
    body: "The number of resources in the archive by state: published ones, hidden or archived ones, and ones whose file checks failed.",
  },
  "admin.content.published": {
    title: "Published resources",
    body: "Resources that passed review and that students can see and download now.",
  },
  "admin.content.hidden": {
    title: "Hidden or archived resources",
    body: "Resources taken off the site by staff or by the automatic report limit. Administrators can restore or remove them.",
  },
  "admin.content.failed": {
    title: "Resources with failed checks",
    body: "Uploads whose file checks failed, so they never reached review. They did not reach review.",
  },
  "admin.overview.sections": {
    title: "Sections",
    body: "A tile for every section of the administration area. The small number on a tile is how many entries are in it, or how many requests are open.",
  },
  "admin.section-count": {
    title: "Number in the section",
    body: "How many entries the section holds. For Users it is all accounts, for Support requests it is the open ones, and for the catalogue lists it is the entries in the list.",
  },

  // Administration: hidden, audit, search, support.
  "admin.hidden": {
    title: "Hidden and archived resources",
    body: "Resources students cannot see. Open one to restore it, or to remove it permanently, which cannot be undone. Restoring fails if the same file was uploaded again since.",
  },
  "admin.hidden-resource": {
    title: "Resource",
    body: "The title of the resource. Click it, or the row, to open its review page, where you can restore it or remove it for good.",
  },
  "admin.hidden-course": {
    title: "Course",
    body: "The code of the course the resource belongs to. It tells you which course lost the resource from its list.",
  },
  "admin.hidden-status": {
    title: "Status",
    body: "Hidden means it was taken off the site, by staff or by the report limit. Archived means it was retired. Students cannot see either.",
  },
  "admin.hidden-updated": {
    title: "Updated",
    body: "When the resource last changed, which is usually when it was hidden or archived, in Pakistan time. The newest come first.",
  },
  "admin.audit": {
    title: "Audit logs",
    body: "A record of staff actions, newest first, with who did it, to what, why and when. Use the filters to follow one person or one entry. The log cannot be edited here.",
  },
  "admin.audit-actor": {
    title: "Actor ID filter",
    body: "Shows only actions done by one account. Paste the account's ID, which is a long code with hyphens. Press Apply filters to use it.",
  },
  "admin.audit-entity": {
    title: "Entity ID filter",
    body: "Shows only actions on one entry, for example one resource or one user. Paste its ID, a long code with hyphens. Press Apply filters to use it.",
  },
  "admin.audit-type": {
    title: "Type filter",
    body: "Shows only actions on one kind of entry, such as a resource, a user, a role or a setting. Choose All types to see everything.",
  },
  "admin.audit-action": {
    title: "Action filter",
    body: "Shows only actions with this name, for example approved or suspended. Type the exact name and press Apply filters.",
  },
  "admin.audit-apply": {
    title: "Apply filters",
    body: "Uses the four filters you filled in and shows the first page of matching actions. It only changes what you see.",
  },
  "admin.audit-clear": {
    title: "Clear",
    body: "Empties all the filters and shows every action again, from the first page. It does not change the log.",
  },
  "admin.audit-col-action": {
    title: "Action",
    body: "What was done, for example approved, rejected or suspended. The words come from the action itself.",
  },
  "admin.audit-col-actor": {
    title: "Actor",
    body: "Who did it. System means the platform did it by itself, such as an automatic hide.",
  },
  "admin.audit-col-entity": {
    title: "Entity",
    body: "What it was done to, with its kind below. A resource is a link to its review page.",
  },
  "admin.audit-col-reason": {
    title: "Reason",
    body: "The reason the person wrote. It reads None recorded when the action did not ask for one.",
  },
  "admin.audit-col-when": {
    title: "When",
    body: "The date and time the action was saved, in Pakistan time. The newest actions are at the top of the list.",
  },
  "admin.audit-col-details": {
    title: "Details",
    body: "Extra facts saved with the action, such as the earlier status. Open View details to read them. It says None when nothing more was saved.",
  },
  "admin.noresults": {
    title: "No-result search queries",
    body: "Words students searched for and found nothing. If many ask for the same thing, a course or name may be missing. The list stays empty while recording is off in Runtime settings.",
  },
  "admin.noresults-query": {
    title: "Query",
    body: "The words the student typed into search and that found nothing. Look for spelling variants of the same thing.",
  },
  "admin.noresults-count": {
    title: "Occurrences",
    body: "How many times this search found nothing. A high number means many students looked for it.",
  },
  "admin.noresults-last": {
    title: "Last searched",
    body: "When someone last made this search, in Pakistan time. A recent date means the gap in the catalogue still hurts.",
  },
  "admin.support": {
    title: "Support requests",
    body: "Requests for help that need staff, such as a corrected admission year or a school change. Waiting ones come first, then decided ones, newest first.",
  },
  "admin.support-status": {
    title: "Status filter",
    body: "Shows only requests that are pending, approved or rejected. Choose All statuses to see every request.",
  },
  "admin.support-category": {
    title: "Category filter",
    body: "Shows only one kind of request, such as batch correction, school change, account issue, feedback or other. Choose All categories to see every one.",
  },
  "admin.support-col-request": {
    title: "Request",
    body: "The kind of help the student asked for. Click the row to read it and decide.",
  },
  "admin.support-col-requester": {
    title: "Requester",
    body: "The student who asked for help. Their email address is in the panel that opens.",
  },
  "admin.support-col-status": {
    title: "Status",
    body: "Pending means nobody has decided yet. Approved and rejected are final. A decided request cannot be decided again.",
  },
  "admin.support-col-submitted": {
    title: "Submitted",
    body: "When the student sent the request, in Pakistan time. Waiting requests are listed oldest first, so the longest wait is on top.",
  },
  "admin.support-col-decided": {
    title: "Decided",
    body: "Who decided the request and when, in Pakistan time. It reads Waiting while nobody has decided it yet.",
  },
  "admin.support-col-action": {
    title: "Action",
    body: "Opens the request. The button says Review while it is pending, if you may decide it, and View after it has been decided.",
  },
  "admin.support-details": {
    title: "Request details",
    body: "What the student asked for and why, with their email address and, for a school change or admission year correction, the school or year they want. A decided request also shows the reason given.",
  },
  "admin.support-decision": {
    title: "Decision",
    body: "Approve or reject the request. Approving an admission year correction changes the student's year. Approving a school change lets them use the school they asked for. Reject asks you to confirm.",
  },
  "admin.support-save": {
    title: "Save support decision",
    body: "Saves your decision and the reason, which is required. A request can be decided only once, so check before you save. Only people who may edit users see this form.",
  },

  // Administration: settings.
  "admin.settings": {
    title: "Runtime settings",
    body: "Limits and switches that the platform reads while it runs. A change applies at once without a new release and is written to the audit log with your reason. You need permission to edit them.",
  },
  "admin.settings-group": {
    title: "Group of settings",
    body: "Settings that belong together, grouped by the first word of their key, such as uploads, search or notifications.",
  },
  "admin.setting-edit": {
    title: "Edit a setting",
    body: "Opens a small form under the setting to change its value. Close it to leave without saving. Only people who may edit settings see this button.",
  },
  "admin.setting-default": {
    title: "Default value",
    body: "The value the setting had when it was created. Type it in again to go back to it.",
  },
  "admin.setting-input": {
    title: "New value",
    body: "The value to save. A number must stay within the limits of the field. Some settings are a switch, a list of choices to tick or a piece of text.",
  },
  "admin.setting-save": {
    title: "Save setting",
    body: "Saves the new value with your reason. It applies at once. If someone else changed the setting after you opened it, the save is refused and the list is reloaded.",
  },

  // Runtime settings, one text per key. Underscores in a key become hyphens here.
  "admin.setting.uploads.daily-limit": {
    title: "Daily upload limit",
    body: "How many new resources one student may submit in a day. The day ends at midnight in the upload time zone. Resubmitting a resource that was sent back does not count again.",
  },
  "admin.setting.uploads.timezone": {
    title: "Upload day time zone",
    body: "The time zone, written as a region name such as Asia/Karachi, that decides when a new day starts for the daily upload limit.",
  },
  "admin.setting.uploads.max-bytes": {
    title: "Largest file size",
    body: "The biggest size, in bytes, that one uploaded file may have. Larger files are refused. The form refuses a value above the highest the system allows.",
  },
  "admin.setting.uploads.max-files": {
    title: "Files per upload",
    body: "The largest number of files that one version of a resource may hold. A student who adds more is refused.",
  },
  "admin.setting.uploads.max-tags": {
    title: "Tags per resource",
    body: "The largest number of tags a student may put on one resource. Zero means no tags are allowed.",
  },
  "admin.setting.uploads.formats": {
    title: "Allowed file formats",
    body: "The file types students may upload. Tick the ones to allow. A type that is not ticked is refused. Files already stored are not touched.",
  },
  "admin.setting.uploads.enabled": {
    title: "Uploads switched on",
    body: "The main switch for uploading. While it is off, students cannot submit new resources or get upload links. Browsing and downloading are not affected.",
  },
  "admin.setting.uploads.links-enabled": {
    title: "Web links allowed",
    body: "Whether a student may submit a web address instead of a file. While it is off, only files can be submitted. Links already published stay.",
  },
  "admin.setting.uploads.url-seconds": {
    title: "Upload link lifetime",
    body: "How many seconds a student has to start sending a file after the system gives them an upload link. After that the link stops working and a new one is needed.",
  },
  "admin.setting.downloads.url-seconds": {
    title: "Download link lifetime",
    body: "How many seconds a download or review preview link keeps working. It is short on purpose so links cannot be passed around for long.",
  },
  "admin.setting.auth.verification-seconds": {
    title: "Sign-up verification time",
    body: "How many seconds a new student has to confirm their email address. After that they need a new link. The sign-in provider may set a lower limit.",
  },
  "admin.setting.rate.public": {
    title: "Requests per minute: visitors",
    body: "How many requests a minute one visitor who is not signed in may make. Over the limit, the site asks them to wait. A visitor is told apart by their network address.",
  },
  "admin.setting.rate.auth": {
    title: "Requests per minute: sign-in",
    body: "How many requests a minute may go to the sign-in and sign-up pages from one address. A low number slows down people who try many passwords.",
  },
  "admin.setting.rate.student": {
    title: "Requests per minute: students",
    body: "How many requests a minute one signed-in student may make. Over the limit, the site asks them to wait a moment.",
  },
  "admin.setting.rate.moderator": {
    title: "Requests per minute: moderators",
    body: "How many requests a minute one signed-in moderator may make. It applies to moderators who are not administrators.",
  },
  "admin.setting.rate.administrator": {
    title: "Requests per minute: administrators",
    body: "How many requests a minute one signed-in administrator may make. Over the limit, the site asks them to wait a moment.",
  },
  "admin.setting.rate.search": {
    title: "Searches per minute",
    body: "How many searches and search suggestions one person may make in a minute. It is checked on top of their general limit and stops one person from flooding search.",
  },
  "admin.setting.rate.signing": {
    title: "File links per minute",
    body: "How many download links, review previews and profile picture uploads one person may ask for in a minute. It is checked on top of their general limit.",
  },
  "admin.setting.pagination.default": {
    title: "Default list size",
    body: "How many entries a list shows on one page when the page does not ask for a number. It cannot be higher than the largest page size.",
  },
  "admin.setting.pagination.max-size": {
    title: "Largest list size",
    body: "The most entries one page of a list may hold, even if the page asks for more.",
  },
  "admin.setting.pagination.max-page": {
    title: "Highest page number",
    body: "The furthest page a list can be opened at. Requests for a later page are refused, so use filters to reach older entries.",
  },
  "admin.setting.search.page-size": {
    title: "Search results per page",
    body: "How many results one page of search shows. Smaller pages load faster, bigger ones need less clicking.",
  },
  "admin.setting.search.suggestion-limit": {
    title: "Number of suggestions",
    body: "The most suggestions shown while a student types in the search box. A longer list is slower to read.",
  },
  "admin.setting.search.suggestion-min-chars": {
    title: "Letters before suggestions",
    body: "How many characters a student must type before suggestions appear. A higher number means fewer, more useful suggestions.",
  },
  "admin.setting.search.log-empty": {
    title: "Record empty searches",
    body: "When on, searches that find nothing are saved and shown in No-result search queries. When off, nothing is saved and that page stays empty.",
  },
  "admin.setting.search.fallback-below": {
    title: "When to search more loosely",
    body: "If a normal search finds fewer results than this, a looser search for similar spellings also runs. Zero turns the looser search off.",
  },
  "admin.setting.search.trigram-min": {
    title: "Minimum spelling similarity",
    body: "How alike a word must be to the search words, on a scale up to 1, to count in the looser search. A higher number gives fewer and closer matches.",
  },
  "admin.setting.search.title-weight": {
    title: "Ranking weight: title",
    body: "How much a match in the resource title counts when search results are put in order. A higher number puts title matches higher.",
  },
  "admin.setting.search.course-weight": {
    title: "Ranking weight: course",
    body: "How much a match in the course code or course title counts when search results are put in order. A higher number puts course matches higher.",
  },
  "admin.setting.search.metadata-weight": {
    title: "Ranking weight: details",
    body: "How much a match in the other details, such as description and tags, counts when search results are put in order.",
  },
  "admin.setting.search.content-weight": {
    title: "Ranking weight: file text",
    body: "How much a match in the text read from the files counts when search results are put in order. It is normally the lowest weight.",
  },
  "admin.setting.search.helpful-weight": {
    title: "Ranking weight: helpful votes",
    body: "How much each helpful vote adds when search results are put in order. The number of votes that count is limited by the helpful cap.",
  },
  "admin.setting.search.recent-boost": {
    title: "Ranking boost: recent",
    body: "How much newer resources are pushed up in search results. It applies to resources inside the recent days window. Zero turns the boost off.",
  },
  "admin.setting.search.programme-boost": {
    title: "Ranking boost: own programme",
    body: "How much resources from the student's own programme are pushed up in search results. Zero turns the boost off.",
  },
  "admin.setting.search.helpful-cap": {
    title: "Most helpful votes counted",
    body: "The highest number of helpful votes that count towards ranking. Votes above it are ignored, so one very popular resource cannot hide all others.",
  },
  "admin.setting.search.recent-days": {
    title: "Recent window in days",
    body: "How many days back a resource still counts as recent for the recent boost. Older resources get no boost.",
  },
  "admin.setting.profiles.academic-start-month": {
    title: "Academic year start month",
    body: "The month, as a number from 1 to 12, when a new academic year begins. It is used to work out the year label shown for students.",
  },
  "admin.setting.moderation.report-threshold": {
    title: "Reports before hiding",
    body: "How many different students must report a resource before it is hidden automatically. It only takes effect while automatic hiding is switched on.",
  },
  "admin.setting.moderation.auto-hide": {
    title: "Hide when reported often",
    body: "When on, a resource is hidden by itself once enough students have reported it. When off, reports only appear in the Reports list for staff to decide.",
  },
  "admin.setting.moderation.escalation-hours": {
    title: "Hours before escalation",
    body: "How many hours an upload may wait for review before it is escalated. After that only administrators can decide it and moderators no longer see it.",
  },
  "admin.setting.checks.extract-pages": {
    title: "Pages read for text",
    body: "The most pages or slides the system reads from a file to get its text, which is used for search and for the preview text. Zero turns text reading off.",
  },
  "admin.setting.checks.title-similarity": {
    title: "Title similarity limit",
    body: "How alike two titles in the same course must be, on a scale up to 1, to be shown as possible duplicates. A lower number flags more resources.",
  },
  "admin.setting.checks.title-flags": {
    title: "Flag similar titles",
    body: "When on, uploads whose title is close to another resource in the same course are marked as possible duplicates for the reviewer. When off, no such marks are made.",
  },
  "admin.setting.checks.attempts": {
    title: "File scan attempts",
    body: "The total number of times the system tries to scan a file, including the first try. A file that still cannot be scanned after the last try is not tried again.",
  },
  "admin.setting.notifications.digest-hour": {
    title: "Digest email hour",
    body: "The hour of the day, from 0 to 23, when moderators get the daily summary email. It uses the digest time zone.",
  },
  "admin.setting.notifications.digest-minute": {
    title: "Digest email minute",
    body: "The minute past the hour, from 0 to 59, when moderators get the daily summary email. It uses the digest time zone.",
  },
  "admin.setting.notifications.digest-timezone": {
    title: "Digest time zone",
    body: "The time zone, written as a region name such as Asia/Karachi, in which the digest hour and minute are read.",
  },
  "admin.setting.notifications.email-attempts": {
    title: "Email delivery attempts",
    body: "The total number of times the system tries to send one email, including the first try. After the last failed try it gives up on that email.",
  },
  "admin.setting.notifications.uploader-inbox": {
    title: "Messages for uploaders",
    body: "When on, uploaders get messages in the site inbox about what happens to their uploads. When off, those messages are not created.",
  },
  "admin.setting.notifications.moderator-inbox": {
    title: "Messages for moderators",
    body: "When on, moderators get messages in the site inbox about work waiting for them. When off, those messages are not created.",
  },
  "admin.setting.notifications.course-inbox": {
    title: "Messages for course followers",
    body: "When on, students who follow a course get a message in the site inbox when new material is published in it. When off, those messages are not created.",
  },
  "admin.setting.notifications.decision-email": {
    title: "Decision emails",
    body: "When on, an uploader also gets an email when their upload is sent back for changes or rejected. When off, they only see it in the site.",
  },
  "admin.setting.notifications.digest-email": {
    title: "Daily digest email",
    body: "When on, moderators get one summary email a day about pending and escalated uploads, at the digest time. When off, no digest is sent.",
  },
  "admin.setting.notifications.changes-requested-subject": {
    title: "Subject: changes requested",
    body: "The subject line of the email sent when an upload is sent back for changes. Words in double curly brackets, such as the name or title, are filled in for each email.",
  },
  "admin.setting.notifications.changes-requested-body": {
    title: "Text: changes requested",
    body: "The plain text of the email sent when an upload is sent back for changes. Words in double curly brackets are filled in for each email, and only the listed words work.",
  },
  "admin.setting.notifications.rejected-subject": {
    title: "Subject: rejected",
    body: "The subject line of the email sent when an upload is rejected. Words in double curly brackets, such as the name or title, are filled in for each email.",
  },
  "admin.setting.notifications.rejected-body": {
    title: "Text: rejected",
    body: "The plain text of the email sent when an upload is rejected. Words in double curly brackets are filled in for each email, and only the listed words work.",
  },
  "admin.setting.notifications.digest-subject": {
    title: "Subject: daily digest",
    body: "The subject line of the daily summary email for moderators. Words in double curly brackets, such as the date, are filled in for each email.",
  },
  "admin.setting.notifications.digest-body": {
    title: "Text: daily digest",
    body: "The plain text of the daily summary email for moderators. Words in double curly brackets, such as the counts, are filled in for each email.",
  },
  "admin.setting.content-checks.text-threshold": {
    title: "Abusive language limit",
    body: "The score, from 0 to 1, at which the content check marks text as abusive. At or above it the upload is held for a reviewer. A lower number holds more uploads.",
  },
  "admin.setting.content-checks.image-threshold": {
    title: "Nudity limit",
    body: "The score, from 0 to 1, at which the content check marks an image as showing nudity. At or above it the upload is held for a reviewer. A lower number holds more uploads.",
  },
  "admin.setting.content-checks.action": {
    title: "What happens to flagged uploads",
    body: "What the system does with an upload the content check flagged. The only choice is to hold it privately until a reviewer approves or rejects it.",
  },

  // Administration: catalogue lists.
  "admin.cat-filter": {
    title: "Filter by parent",
    body: "Shows only entries that belong to the campus, school or course you choose, depending on the list. Choose All to see every entry again. It only changes what you see.",
  },
  "admin.cat-search": {
    title: "Search this list",
    body: "Type part of a name or code and press Enter to find entries in this list. Clear the box and press Enter to see everything again.",
  },
  "admin.cat-add": {
    title: "Add an entry",
    body: "Opens a form to create a new entry in this list. It appears on student pages when active. You need permission to edit the catalogue to see this button.",
  },
  "admin.cat-col-entry": {
    title: "Entry",
    body: "The name of the entry, shown the way students see it, with its code where there is one. Click the row to edit it.",
  },
  "admin.cat-col-city": {
    title: "City",
    body: "The city where the campus is. It is shown to help staff tell campuses apart.",
  },
  "admin.cat-col-location": {
    title: "Location",
    body: "A more exact place for the campus, such as an address or an area. It is optional and may be empty.",
  },
  "admin.cat-col-campus": {
    title: "Campus",
    body: "The code of the campus the school belongs to. A school is always on exactly one campus.",
  },
  "admin.cat-col-school": {
    title: "School",
    body: "The school the entry belongs to. For an email domain, it is the school the domain is tied to, and Any school means it is not tied to one.",
  },
  "admin.cat-col-years": {
    title: "Years",
    body: "How many years the programme lasts. It is the whole number of years a student takes to finish it.",
  },
  "admin.cat-col-status": {
    title: "Status",
    body: "Active entries can be chosen. Inactive entries stay in this list so they can be switched on again.",
  },
  "admin.cat-col-actions": {
    title: "Actions",
    body: "The things you may do with this entry, such as edit it, manage its links or switch it on or off. Which buttons appear depends on your permissions.",
  },
  "admin.cat-edit": {
    title: "Edit the entry",
    body: "Opens the form to change this entry. A change is refused if someone else changed the entry while the form was open, so you never overwrite their work.",
  },
  "admin.cat-links": {
    title: "Links of the entry",
    body: "Opens the extra links of this course or instructor: other names and linked programmes for a course, linked schools for an instructor.",
  },
  "admin.cat-merge": {
    title: "Merge offerings",
    body: "Moves the resources of this offering into another offering of the same course and removes this one. The button is for repairing duplicates. There is no button to undo it.",
  },
  "admin.cat-activate": {
    title: "Activate or deactivate",
    body: "Switches the entry on or off. An inactive entry stays in this list so it can be switched on again. Deactivating asks you to confirm and for a reason.",
  },
  "admin.field.campus-code": {
    title: "Campus code",
    body: "A short code in capital letters and digits, with single hyphens between parts. It is set when the campus is created and cannot be changed afterwards.",
  },
  "admin.field.name": {
    title: "Name",
    body: "The name students will see for this entry. Keep it clear and spelled the way people expect, because they use it to search and to choose.",
  },
  "admin.field.city": {
    title: "City",
    body: "The city where the campus is. It is required, up to two hundred characters, and shown in the campus list.",
  },
  "admin.field.location": {
    title: "Location",
    body: "A more exact place for the campus, such as an address or an area of the city. It is optional, up to five hundred characters.",
  },
  "admin.field.campus": {
    title: "Campus of the school",
    body: "The campus this school is on. It is chosen when the school is created and cannot be changed afterwards.",
  },
  "admin.field.abbreviation": {
    title: "Abbreviation",
    body: "The short form of the school name, in capital letters and digits with single hyphens. It is shown next to courses and in lists.",
  },
  "admin.field.school": {
    title: "School",
    body: "The school this entry belongs to. For a new programme or course it is chosen when it is created and cannot be changed afterwards.",
  },
  "admin.field.duration": {
    title: "Duration in years",
    body: "How many years the programme takes, as a whole number of one or more. It is shown in the programmes list.",
  },
  "admin.field.course-code": {
    title: "Course code",
    body: "The code of the course, as students know it. Letters, digits, spaces and hyphens only. It is how students recognise the course in search.",
  },
  "admin.field.course-title": {
    title: "Course title",
    body: "The full title of the course, shown beside its code in lists and search results. Up to two hundred characters.",
  },
  "admin.field.course": {
    title: "Course of the offering",
    body: "The course this offering belongs to. It is chosen when the offering is created and cannot be changed afterwards.",
  },
  "admin.field.term": {
    title: "Term",
    body: "The term in which the course was given. It is optional. Resources of the offering show it as their term.",
  },
  "admin.field.instructor": {
    title: "Instructor",
    body: "The instructor who gave the course in that term. It is optional. Resources of the offering show it as their instructor.",
  },
  "admin.field.description": {
    title: "Description",
    body: "A short text that tells students what this entry is, for example an instructor's field or what a resource type holds. It is optional.",
  },
  "admin.field.schools": {
    title: "Schools of the instructor",
    body: "Tick every school where the instructor teaches, up to one hundred. It is set when the instructor is created. Afterwards use Links to add or remove one.",
  },
  "admin.field.season": {
    title: "Season",
    body: "The season of the term: Spring, Summer, Fall or Winter. Together with the year it names the term, for example Fall 2025.",
  },
  "admin.field.year": {
    title: "Year",
    body: "The calendar year of the term, as a number. Together with the season it names the term, for example Fall 2025.",
  },
  "admin.field.domain": {
    title: "Email domain",
    body: "The part of an email address after the @ sign, such as example.edu.pk. It is set when the domain is created and cannot be changed afterwards.",
  },
  "admin.field.domain-school": {
    title: "School of the domain",
    body: "Ties the domain to one school, so students who sign up with it belong there. Leave it empty if the domain is not tied to any school. It is optional.",
  },
  "admin.cat-save": {
    title: "Save the entry",
    body: "Saves the entry with your reason. A save is refused if someone else changed the entry while this form was open. It is also refused if you changed nothing. Open the entry again to see their version.",
  },
  "admin.cat-activate-save": {
    title: "Save status",
    body: "Switches the entry on or off with your reason. Deactivating asks you to confirm. The entry stays in the list either way. A save is refused if someone else changed it first.",
  },
  "admin.cat-merge-note": {
    title: "About merging",
    body: "Merging moves all resources of this offering to the offering you pick. Only offerings of the same course are offered. There is no button to undo it.",
  },
  "admin.cat-merge-target": {
    title: "Target offering",
    body: "The offering that will receive the resources. This offering is removed after the merge, so choose the one that should stay.",
  },
  "admin.cat-merge-save": {
    title: "Merge offerings",
    body: "Moves the resources to the target offering after you confirm, and writes your reason to the audit log. Students then find those resources under the target offering.",
  },
  "admin.links-aliases": {
    title: "Course aliases",
    body: "Other names for the course, such as an old code or a short form. Students who search by an alias find the course. Remove an alias with the entry's own button.",
  },
  "admin.alias-name": {
    title: "New alias",
    body: "The other name to add, up to two hundred characters. Students who search for it will find this course.",
  },
  "admin.alias-add": {
    title: "Add alias",
    body: "Adds the alias to the course with your reason. It takes effect at once.",
  },
  "admin.links-linked": {
    title: "Linked programmes or schools",
    body: "For a course, the programmes that teach it. For an instructor, the schools where they teach. Moderators review courses of the programmes in their scope.",
  },
  "admin.link-remove": {
    title: "Remove a link",
    body: "Opens the form to remove this entry from the list. Only people who may remove catalogue entries can open it. Others can only read the list.",
  },
  "admin.link-remove-save": {
    title: "Remove link",
    body: "Takes away the link or alias after you confirm, with your reason. You can add it again later. The course or instructor itself stays.",
  },
  "admin.link-target": {
    title: "Entry to link",
    body: "Pick the programme or school to link. Entries that are already linked are not offered.",
  },
  "admin.link-add": {
    title: "Add link",
    body: "Links the picked entry with your reason. It takes effect at once. For a course it also lets moderators of that programme review the course.",
  },

  // Administration: roles.
  "admin.roles": {
    title: "Roles",
    body: "A role is a set of permissions that can be given to people. Student, moderator and administrator are built in and fixed. Custom roles are made by built-in administrators. Everyone keeps the student role.",
  },
  "admin.role-add": {
    title: "Add role",
    body: "Opens a form to make a custom role by choosing what it may view, edit and remove in each area. Only built-in administrators see it.",
  },
  "admin.role-col-role": {
    title: "Role",
    body: "The name and short description of the role. Built-in roles carry a lock because they cannot be changed. Click the name to read or edit the role.",
  },
  "admin.role-builtin": {
    title: "Built-in role",
    body: "The system created this role and its permissions are fixed. You can read it but not change or delete it.",
  },
  "admin.role-col-permissions": {
    title: "Permissions",
    body: "How many of the possible permissions the role has switched on. There is one for each area and action, so the total is the number of areas times three.",
  },
  "admin.role-col-users": {
    title: "Users",
    body: "How many accounts hold the role. Click the number to see them and, if you may, take the role away from one.",
  },
  "admin.role-col-actions": {
    title: "Actions",
    body: "Edit or delete a custom role. Built-in roles show nothing here. Only built-in administrators see this column.",
  },
  "admin.role-edit": {
    title: "Edit role",
    body: "Opens the role so you can change its name, description and permissions. People who hold the role are affected as soon as you save. A save is refused if someone else changed the role first.",
  },
  "admin.role-delete": {
    title: "Delete role",
    body: "Opens the form to delete this custom role. A role that people still hold cannot be deleted, so take it away from them first.",
  },
  "admin.role-delete-save": {
    title: "Delete role for good",
    body: "Deletes the role after you confirm, with your reason. It fails while anyone still holds it. A deleted role has to be made again from scratch.",
  },
  "admin.role-name": {
    title: "Role name",
    body: "The name people see for this role, up to sixty characters. It is also the name shown in the Users list and in the role boxes.",
  },
  "admin.role-description": {
    title: "Role description",
    body: "A short note on what the role is for, up to three hundred characters. It is optional and shown in the roles list.",
  },
  "admin.role-grid": {
    title: "Permissions by area",
    body: "A table of areas and actions. A tick gives the role that action in that area. Holders of several roles get everything any of their roles allows.",
  },
  "admin.role-enable-all": {
    title: "Enable all",
    body: "Ticks every box in the table, so the role gets every permission. Nothing is saved until you press Save. Think before you save it.",
  },
  "admin.role-clear-all": {
    title: "Clear all",
    body: "Unticks every box in the table, so the role has no permission. Nothing is saved until you press Save.",
  },
  "admin.role-area.browse": {
    title: "Browse and download",
    body: "The part of the site where students search, open and download resources, and keep bookmarks, helpful votes and followed courses.",
  },
  "admin.role-area.upload": {
    title: "Upload",
    body: "The part of the site where students send in resources, manage their drafts and ask for missing catalogue entries.",
  },
  "admin.role-area.review": {
    title: "Review queue",
    body: "The review area: the queue of uploads, reports, and the decisions on resources, including hidden and escalated ones.",
  },
  "admin.role-area.catalogue": {
    title: "Catalogue",
    body: "The catalogue lists and the final decisions on requests for new entries. It also includes the no-result search list.",
  },
  "admin.role-area.users": {
    title: "Users and roles",
    body: "The user list, roles and support requests. Giving roles to people and defining roles always stay with built-in administrators.",
  },
  "admin.role-area.settings": {
    title: "Settings",
    body: "The overview figures, the runtime settings and the audit logs of the administration area.",
  },
  "admin.role-action.view": {
    title: "View",
    body: "Allows reading in this area: opening lists, pages and files without changing anything. It is the least a role needs to use the area.",
  },
  "admin.role-action.edit": {
    title: "Add or edit",
    body: "Allows adding something new or changing something that exists in this area, such as saving a form, making a decision or sending a file.",
  },
  "admin.role-action.remove": {
    title: "Remove",
    body: "Allows taking something away in this area, such as deleting a draft or a link. It is a separate tick so that people can edit without being able to delete.",
  },
  "admin.perm.browse.view": {
    title: "Browse: view",
    body: "Lets holders search, read suggestions, open resources and courses, download files and read public profiles.",
  },
  "admin.perm.browse.edit": {
    title: "Browse: add or edit",
    body: "Lets holders bookmark resources, mark them as helpful, report them and follow courses.",
  },
  "admin.perm.browse.remove": {
    title: "Browse: remove",
    body: "Lets holders take away their bookmarks and helpful marks and stop following courses.",
  },
  "admin.perm.upload.view": {
    title: "Upload: view",
    body: "Lets holders see their own uploads, their drafts, their upload allowance for the day and their catalogue requests.",
  },
  "admin.perm.upload.edit": {
    title: "Upload: add or edit",
    body: "Lets holders create drafts, add files, edit details, submit resources for review and send requests for missing catalogue entries.",
  },
  "admin.perm.upload.remove": {
    title: "Upload: remove",
    body: "Lets holders delete their own drafts and take files out of a draft. Resources already sent in are not affected.",
  },
  "admin.perm.review.view": {
    title: "Review: view",
    body: "Lets holders open the review area: the queue, reports, catalogue requests and the review page of a resource. They can read but not decide.",
  },
  "admin.perm.review.edit": {
    title: "Review: add or edit",
    body: "Lets holders decide resources, preview files and dismiss reports. A holder only works on the programmes an administrator gave them.",
  },
  "admin.perm.review.remove": {
    title: "Review: remove",
    body: "Lets holders remove a hidden or archived resource permanently. Built-in moderators do not have it, because it cannot be undone.",
  },
  "admin.perm.catalogue.view": {
    title: "Catalogue: view",
    body: "Lets holders open the catalogue lists, including inactive entries, and the no-result searches.",
  },
  "admin.perm.catalogue.edit": {
    title: "Catalogue: add or edit",
    body: "Lets holders add and edit entries, switch them on or off, merge offerings, add links and give the final decision on catalogue requests.",
  },
  "admin.perm.catalogue.remove": {
    title: "Catalogue: remove",
    body: "Lets holders remove aliases and links from courses and instructors. It does not delete the entries themselves.",
  },
  "admin.perm.users.view": {
    title: "Users: view",
    body: "Lets holders open the user list, the roles list and the support requests, and read the details of a person.",
  },
  "admin.perm.users.edit": {
    title: "Users: add or edit",
    body: "Lets holders suspend and unsuspend accounts, set moderator scopes and decide support requests. Giving roles stays with built-in administrators.",
  },
  "admin.perm.users.remove": {
    title: "Users: remove",
    body: "Reserved for removals in the user area. Taking a role away from a person and deleting a role stay with built-in administrators, so ticking it adds nothing today.",
  },
  "admin.perm.settings.view": {
    title: "Settings: view",
    body: "Lets holders open the overview figures, the runtime settings and the audit logs.",
  },
  "admin.perm.settings.edit": {
    title: "Settings: add or edit",
    body: "Lets holders change the runtime settings. Each change is written to the audit log with the reason.",
  },
  "admin.perm.settings.remove": {
    title: "Settings: remove",
    body: "Reserved for removals in the settings area. Settings cannot be removed, so ticking it adds nothing today.",
  },
  "admin.role-save": {
    title: "Save role",
    body: "Saves the name, description and permissions with your reason. People who hold the role are affected at once. A save is refused if someone else changed the role while this form was open.",
  },
  "admin.role-discard": {
    title: "Discard",
    body: "Closes the form without saving. Everything you changed in it, including ticked permissions, is lost.",
  },
  "admin.role-close": {
    title: "Close",
    body: "Closes the role. This role cannot be changed here, so there is nothing to save.",
  },
  "admin.role-members": {
    title: "People with this role",
    body: "The accounts that hold the role, with their email and whether they are active or suspended. Remove takes the role away from one person.",
  },
  "admin.role-member-remove": {
    title: "Remove the role",
    body: "Starts taking this role away from the person. You are asked for a reason and to confirm. The student role cannot be removed, and only built-in administrators can remove others.",
  },
  "admin.role-revoke": {
    title: "Remove role from person",
    body: "The form that takes the role away from this person. They lose what the role allowed at once. You can give the role back later in Users.",
  },
  "admin.role-revoke-save": {
    title: "Remove role",
    body: "Takes the role away after you confirm, with your reason. The person keeps their account and any other roles.",
  },

  // Administration: users.
  "admin.users": {
    title: "Users",
    body: "Every account on NustVerse. Search by name or email, narrow by role, status or programme, then open a person to suspend them, change their roles or set their review scopes.",
  },
  "admin.users-search": {
    title: "Search users",
    body: "Type part of a name or an email address and press Enter. Clear the box and press Enter to see everyone again.",
  },
  "admin.users-role": {
    title: "Role filter",
    body: "Shows only people who hold the role you choose. Custom roles are listed too. Everyone has the student role.",
  },
  "admin.users-status": {
    title: "Account status filter",
    body: "Shows only active accounts or only suspended ones. Choose All statuses to see both.",
  },
  "admin.users-programme": {
    title: "Programme filter",
    body: "Shows only students who are in the programme you choose. Type to search the list.",
  },
  "admin.users-col-name": {
    title: "Name",
    body: "The name the person gave. It reads Profile incomplete if they have not filled in their profile yet. Click the row to manage the person.",
  },
  "admin.users-col-email": {
    title: "Email",
    body: "The email address the account signs in with. It is the best way to tell two people with the same name apart.",
  },
  "admin.users-col-programme": {
    title: "Programme",
    body: "The programme the person is in. It reads Unassigned when they have not chosen one.",
  },
  "admin.users-col-roles": {
    title: "Roles",
    body: "Every role the person holds. All accounts hold Student. Moderators and administrators have an extra mark.",
  },
  "admin.users-col-account": {
    title: "Account",
    body: "Active means the person can use the site. Suspended means staff switched the account off.",
  },
  "admin.users-col-action": {
    title: "Action",
    body: "Opens the panel to manage this person: suspend the account, change roles or set review scopes, if your role allows it.",
  },
  "admin.user-details": {
    title: "Account details",
    body: "The person's email with whether it is verified, their roles and their account status. A suspended account also shows the reason it was suspended.",
  },
  "admin.user-suspend": {
    title: "Suspend or unsuspend",
    body: "Switches the account off or on. A suspended person loses access to the site, staff powers included, until unsuspended. You cannot do it to your own account.",
  },
  "admin.user-suspend-save": {
    title: "Suspend or unsuspend account",
    body: "Applies the change after you confirm, with your reason, which is kept in the audit log. It can be undone by doing the opposite.",
  },
  "admin.user-roles": {
    title: "Manage roles",
    body: "Tick the roles the person should hold and save. Newly ticked roles are given and unticked ones are taken away together. Only built-in administrators can do this.",
  },
  "admin.user-role-student": {
    title: "Student role",
    body: "Every account keeps the student role. This box is ticked and cannot be changed.",
  },
  "admin.user-role-check": {
    title: "Role box",
    body: "Tick to give the person this role, untick to take it away. Nothing changes until you press Save roles and confirm. Staff roles give access to the review or administration areas.",
  },
  "admin.user-roles-save": {
    title: "Save roles",
    body: "Gives the ticked roles and removes the unticked ones after you confirm, with your reason. It is refused when you changed nothing. It can be undone by changing the roles again.",
  },
  "admin.user-scopes": {
    title: "Review scopes",
    body: "The programmes and admission years this reviewer may work on. It is shown for people with a review role. Without a scope a moderator has nothing to review.",
  },
  "admin.scope-row": {
    title: "One scope",
    body: "A scope pairs a programme with an admission year. Add one for each programme the reviewer should cover. Each pair may appear only once.",
  },
  "admin.scope-programme": {
    title: "Scope programme",
    body: "The programme this scope covers. The reviewer can then review uploads of courses linked to it. Type to search the list.",
  },
  "admin.scope-year": {
    title: "Admission year",
    body: "The year the students of this scope were admitted, as four digits. It is part of what makes a scope unique.",
  },
  "admin.scope-remove": {
    title: "Remove scope",
    body: "Takes this scope out of the list. It is only taken away from the person when you press Save scopes and confirm.",
  },
  "admin.scope-add": {
    title: "Add scope",
    body: "Adds a blank scope to fill in. You can have up to one hundred. It is only saved when you press Save scopes.",
  },
  "admin.user-scopes-save": {
    title: "Save scopes",
    body: "Replaces the person's scopes with this list after you confirm, with your reason. A save is refused if someone else changed the scopes while this form was open.",
  },

  // Flagged accounts and suspension requests.
  "review.nav.accounts": {
    title: "Flagged accounts",
    body: "Students whose uploads were held or reported too often. Open it to see which uploads count and to ask an administrator for a suspension.",
  },
  "accounts.list": {
    title: "Flagged accounts",
    body: "Students who reached the limit for held uploads or reports. Moderators see a student when at least one counted upload belongs to their programmes. Being on this list changes nothing for the student.",
  },
  "accounts.student": {
    title: "Student",
    body: "The student who owns the uploads, with their programme and admission year. Your own account never appears here.",
  },
  "accounts.reason": {
    title: "Reason",
    body: "What put the account on the list. A red dot marks a limit that was reached, and a grey dot a count that is still below its limit.",
  },
  "accounts.held": {
    title: "Held uploads",
    body: "Different uploads of this student that the automatic check held for abusive language or nudity. An upload stops counting as soon as a reviewer publishes it.",
  },
  "accounts.reports": {
    title: "Students who reported",
    body: "How many different students reported this student's uploads. Several reports from one person count once, and a report stops counting when a reviewer dismisses it.",
  },
  "accounts.latest": {
    title: "Latest",
    body: "When the newest counted upload was checked or reported, in Pakistan time. The most recent case is at the top.",
  },
  "accounts.request": {
    title: "Suspension request",
    body: "Shows whether a reviewer has already asked for this account to be suspended. One request can wait at a time, so you cannot send a second one.",
  },
  "accounts.open": {
    title: "Open",
    body: "Shows the uploads that count against this student and what you can do next. Opening it changes nothing.",
  },
  "accounts.limits": {
    title: "Period and limits",
    body: "How far back the count goes and how many cases put an account on the list. Administrators set these numbers in Runtime settings under Account flags.",
  },
  "accounts.uploads": {
    title: "Uploads that count",
    body: "Each upload behind the flag, with its present status and why it counts. Click a title to open its review page and judge the file yourself before you act.",
  },
  "accounts.ask": {
    title: "Ask for suspension",
    body: "Sends your reason and the present counts to the administrators. The student can keep using NustVerse until one of them decides.",
  },
  "accounts.suspend": {
    title: "Suspend account",
    body: "Closes the account at once and signs the student out. It asks you to confirm. An administrator can lift the suspension later from the Users page.",
  },
  "admin.section.suspensions": {
    title: "Suspension requests",
    body: "Requests from moderators to suspend a student whose uploads were held or reported too often. Only an administrator can approve or reject them.",
  },
  "admin.attention.suspensions": {
    title: "Suspension requests",
    body: "How many requests to suspend an account are waiting for a decision. The link opens the list.",
  },
  "suspensions.list": {
    title: "Suspension requests",
    body: "Moderators send these when a flagged student seems to misuse the archive. Waiting requests come first, oldest on top, then the decided ones.",
  },
  "suspensions.filter": {
    title: "Status filter",
    body: "Shows only requests that are pending, approved or rejected. Choose All statuses to see every request.",
  },
  "suspensions.student": {
    title: "Student",
    body: "The student the request is about. Their account stays open while the request is waiting.",
  },
  "suspensions.asked-by": {
    title: "Asked by",
    body: "The moderator or administrator who sent the request. Talk to them if the reason is not clear enough to decide.",
  },
  "suspensions.status": {
    title: "Status",
    body: "Pending means nobody has decided yet. Approved means the account was suspended, and rejected means it stayed active.",
  },
  "suspensions.sent": {
    title: "Sent",
    body: "When the request was sent, in Pakistan time. The request that has waited longest is on top.",
  },
  "suspensions.decided": {
    title: "Decided",
    body: "Which administrator decided and when, in Pakistan time. It reads Waiting while the request is open.",
  },
  "suspensions.open": {
    title: "Action",
    body: "Opens the request with its reason and counts. You can decide on it there while it is pending, unless it is about your own account.",
  },
  "suspensions.reason": {
    title: "Reason",
    body: "What the person who sent the request wrote. Check it against the uploads before you decide.",
  },
  "suspensions.counts": {
    title: "Counts when sent",
    body: "How many uploads were held and how many students had reported at the moment of the request. The present numbers may differ.",
  },
  "suspensions.decision": {
    title: "Decision",
    body: "Choose whether to suspend the account or keep it active. Either choice starts the count of held uploads and reports again from zero.",
  },
  "suspensions.save": {
    title: "Save the decision",
    body: "Saves your decision and reason after you confirm. If you suspend the account, the student is signed out at once. A request can be decided only once.",
  },
  "admin.setting.accounts.held-upload-limit": {
    title: "Held upload limit",
    body: "How many held uploads put a student on the Flagged accounts list. A lower number flags students sooner. It never suspends anyone by itself.",
  },
  "admin.setting.accounts.report-limit": {
    title: "Report limit",
    body: "How many different students have to report someone's uploads before that account is flagged. It never suspends anyone by itself.",
  },
  "admin.setting.accounts.flag-days": {
    title: "Flag period",
    body: "How many days back held uploads and reports are counted. After that they no longer count towards a flag.",
  },
};
