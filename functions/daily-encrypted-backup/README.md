# Daily Encrypted Backup Function (Appwrite Free Plan)

Appwrite Cloud's native built-in Automated Backups feature is only included on paid Pro/Scale plans.
Deploy this scheduled Appwrite Function on the **Free (Starter)** plan with cron `0 3 * * *` (daily at 03:00 UTC) to:

1. Export all store collections (`store_settings`, `categories`, `products`, `orders`, `order_tracking`, `users`, `admin_users`, `manager_emails`) + `store_media` file manifest.
2. Encrypt the snapshot with **AES-256-GCM** + **SHA-256** integrity checksum.
3. Upload to the private `store_backups_encrypted` Storage bucket (`permissions: []`).
4. Verify the upload and retain the latest **7** encrypted backups automatically.

## Required Function Environment Variables
- `APPWRITE_API_KEY`: Server API key with scopes `databases.read`, `collections.read`, `documents.read`, `files.read`, `files.write`.
- `APPWRITE_DATABASE_ID`: `new_tech_db`
- `APPWRITE_MEDIA_BUCKET_ID`: `store_media`
- `APPWRITE_BACKUP_BUCKET_ID`: `store_backups_encrypted`
- `BACKUP_ENCRYPTION_KEY`: Strong random passphrase (>= 32 characters).
- `BACKUP_MAX_RETAINED`: `7`
