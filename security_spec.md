# Security Specification & Hardened Rules Plan

## 1. Data Invariants
1. `store_settings`, `categories`, and `products` are publicly readable for storefront visitors, and writable ONLY by the verified Owner (`mgapr38@gmail.com` with `email_verified == true`) or an active Google-authenticated Manager listed in `/manager_emails/{email}`.
2. `orders/{orderId}` contains customer PII (`phone`, `address`) and MUST NEVER be readable (`get` or `list`) by anonymous users or non-owners. Only verified Owner/Managers or the signed-in creator (`resource.data.customerUid == request.auth.uid`) can read an order.
3. `order_tracking/{orderNo}` stores ONLY PII-free tracking fields (`orderNo`, `status`, `total`, `itemsCount`, `deliveryLabel`, `paymentLabel`, `paymentVerified`, `itemsSummary`, `placedAt`, `updatedAt`). `allow list: if false;` prevents scraping; `allow get: if isValidOrderNo(orderNo);` lets customers look up status strictly by exact Order ID.
4. `manager_emails/{emailKey}` can only be read by Owner/Managers (or by the signed-in verified user checking their own email document), and only the Owner can create/update/delete manager entries.
5. `users/{userId}` contains private customer profile PII and is strictly restricted to `isOwner(userId)` or `isAdmin()`.
6. All string lengths, numeric bounds, status enums, and `affectedKeys().hasOnly(...)` constraints are strictly validated.

## 2. Adversarial Payloads ("Dirty Dozen")
1. Unauthenticated write to `/products/evil`: rejected (`isAdmin()` required).
2. Unverified-email token claiming `mgapr38@gmail.com` on `/store_settings/main`: rejected (`email_verified == true` required).
3. Signed-in customer attempting `allow list` on `/orders`: rejected (`resource.data.customerUid == request.auth.uid` or `isAdmin()` required).
4. Anonymous user attempting `list` on `/order_tracking`: rejected (`allow list: if false`).
5. Customer creating `/orders/NT-261127-1234` with `paymentVerified: true`: rejected (`paymentVerified == false` enforced on create).
6. Customer creating `/orders/NT-261127-1234` with `status: 'done'`: rejected (`status == 'new'` enforced on create).
7. Customer updating `/orders/NT-261127-1234` to mark `status: 'done'` or `paymentVerified: true`: rejected (only `isAdmin()` can update orders).
8. Manager attempting to add themselves or another manager to `/manager_emails`: rejected (only Owner can manage `/manager_emails`).
9. Non-owner attempting `get` on `/users/otherUser`: rejected.
10. Shadow field injection (`{ ...validProduct, __adminBypass: true }`): rejected via `keys().hasOnly(...)`.
11. Oversized ID poisoning (`1500`-char document ID): rejected via `isValidId(id)` (`size() <= 128`).
12. Negative product price (`price: -100`): rejected (`price > 0` enforced).
