# Typed API client (v2 backend)

The v2 backend publishes an OpenAPI document (drf-spectacular). Angular can generate TypeScript types from it so
requests and responses are checked at compile time.

1. Export the schema from the Django project (SQLite, no database needed):

   ```
   cd ..\..\django\flashyre-django
   python manage.py spectacular --settings=flashyre_django.settings.v2 --file ..\..\angular\Flashyre-Angular\src\app\api-types\openapi.json
   ```

2. Generate the types (downloads `openapi-typescript` on demand; it is not added to package.json):

   ```
   npm run api:types
   ```

   This writes `src/app/api-types/schema.d.ts`.

Errors from the v2 API share one envelope, `{ "error": { "code", "message", "details", "request_id" } }`.
`src/app/interceptors/api-error.interceptor.ts` turns that into an `ApiError`. It is **not registered** yet.
Nothing in the app imports the generated types or the interceptor, so existing behaviour is unchanged.
