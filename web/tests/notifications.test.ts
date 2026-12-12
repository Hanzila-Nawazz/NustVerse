import { describe, expect, it } from "vitest";
import type { Notification } from "../src/lib/api-types";
import { notificationTarget, notificationText } from "../src/lib/notifications";

const own = (status: string, kind = "resource_pending_review") =>
  ({ id: "n", kind, resource_id: "r1", payload: { status } }) as unknown as Notification;

describe("notificationTarget", () => {
  it.each(["processing", "pending_review", "rejected", "check_failed", "hidden", "archived"])(
    "opens an upload that is %s in My uploads", (status) => {
      expect(notificationTarget(own(status))).toEqual({ kind: "href", href: "/profile?tab=uploads&upload=r1" });
    });
  it.each(["changes_requested", "draft"])("opens the editor when the upload is %s", (status) => {
    expect(notificationTarget(own(status))).toEqual({ kind: "href", href: "/contribute?edit=r1" });
  });
  it("opens the detail drawer only for published material", () => {
    expect(notificationTarget(own("published"))).toEqual({ kind: "resource", id: "r1" });
    expect(notificationTarget(own("published", "followed_course_published"))).toEqual({ kind: "resource", id: "r1" });
  });
});

describe("request decisions", () => {
  const decided = (kind: string, payload: Record<string, unknown>) => ({ id: "n", kind, payload }) as unknown as Notification;
  it("names the request and opens the Requests list", () => {
    const school = decided("request_rejected", { status: "rejected", request: "school_change" });
    expect(notificationText(school)).toBe("Your school change request was not accepted");
    expect(notificationTarget(school)).toEqual({ kind: "href", href: "/profile?tab=requests" });
    expect(notificationText(decided("request_approved", { status: "approved", request: "instructor", name: "Dr. Example" })))
      .toBe("Your request to add instructor Dr. Example was approved");
  });
});
