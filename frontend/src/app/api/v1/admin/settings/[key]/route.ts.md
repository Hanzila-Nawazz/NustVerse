# PATCH /api/v1/admin/settings/{key}

Use the Admin guard. Call `operations.patchSetting` through `apiRoute`. Return HTTP 200 using `patchSettingSchema`. Other HTTP methods return 405.
