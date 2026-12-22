# Installation

## Prerequisites

- [Node.js](https://nodejs.org/) **22.14.0 or newer**. `variant-linker`
  requires `>=22.14`, and CI tests Node 22.x and 24.x; `package.json` declares
  the same range in `engines`.
- [npm](https://www.npmjs.com/) 10 or newer (ships with Node 22).

## Setup

1. **Clone the repository**

   ```bash
   git clone https://github.com/kidney-genetics-org/nc-scorer.git
   cd nc-scorer
   ```

2. **Install dependencies**

   ```bash
   npm ci
   ```

   Use `npm install` only when you intend to update `package-lock.json`.

3. **Start development server**

   ```bash
   npm run dev
   ```

   To expose on your network:

   ```bash
   npm run dev -- --host
   ```

4. **Build for production**

   ```bash
   npm run build
   ```

5. **Preview production build**
   ```bash
   npm run preview
   ```

## Development Server

The application runs on `http://localhost:5173` by default. The development server includes:

- Hot module replacement
- Ensembl API proxy (`/ensembl/` routes)
- Performance monitoring (enable via `ENABLE_PERFORMANCE_HINTS`)

## Common Issues

### WSL Users

The development server includes polling configuration for better compatibility with Windows Subsystem for Linux.

### Port Conflicts

If port 5173 is in use, Vite will automatically try the next available port.
