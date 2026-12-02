# Deploy Smart Finance publicly

## Recommended platform: Render
Render can host both the React frontend and Express/SQLite backend from one service. This is more suitable than Vercel/Netlify because authentication and SQLite require server-side processing.

1. Create a GitHub repository for this project.
2. Push all project files, except files ignored by `.gitignore`.
3. In Render, choose **New > Blueprint** and connect the repository.
4. Render will read `render.yaml` and create the web service and persistent SQLite disk.
5. Set `NODE_ENV=production` if it is not set by the blueprint.
6. Deploy and open the generated HTTPS URL.

The application uses `/api/health` for health checks and `npm start` for production.

## Alternative: Docker hosting
The included `Dockerfile` supports Railway, Fly.io, Azure Container Apps and other container platforms.

Build locally:

```bash
docker build -t smart-finance .
docker run --rm -p 3000:3000 -e PORT=3000 -e NODE_ENV=production -v smart-finance-data:/var/data smart-finance
```

Open `http://localhost:3000` for local container testing.
