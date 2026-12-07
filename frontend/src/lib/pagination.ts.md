# `frontend/src/lib/pagination.ts`

## Exports
Export parsePage(search:URLSearchParams):{page:number;per_page:number;offset:number},
listResponse<T>(items:T[],page,perPage,total?,hasMore?):ListResponse<T>, parseSearchPage(search):number.
Strict finite decimal integers page>=1, per_page 1..100 default20; offset bounded to avoid resource exhaustion
(max general page500), stable secondary UUID sort. Search fixed20 and max500; reject per_page other than20.
has_more from limit+1 or exact total/existence query within same snapshot, never items.length==limit alone.
Normalize empty lists [], do not load complete tables for counts. Tests: boundaries, NaN, repeated query keys,
overflow, exact-final-full-page, empty/out-of-range and stable equal timestamps.
