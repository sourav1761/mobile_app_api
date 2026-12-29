/**
 * extract-connection-string.cjs
 *
 * Reads and decrypts the MongoDB URI stored by the Windows billing app.
 * Run from the project root:
 *   npx electron mobile-api/tools/extract-connection-string.cjs
 */
const { app, safeStorage } = require('electron')
const fs = require('fs')
const path = require('path')

// Override the app name so Electron uses the same userData path as the
// Windows billing application.
app.setName('commercial-billing-system')

app.whenReady().then(() => {
  const encPath = path.join(app.getPath('userData'), 'database-config.enc')
  console.log('Looking for encrypted file at:', encPath)

  if (!fs.existsSync(encPath)) {
    console.error('File not found.')
    app.quit()
    return
  }

  if (!safeStorage.isEncryptionAvailable()) {
    console.error('safeStorage encryption is not available.')
    app.quit()
    return
  }

  const encrypted = fs.readFileSync(encPath)
  const uri = safeStorage.decryptString(encrypted)
  console.log('\n=== MongoDB Connection String ===')
  console.log(uri)
  console.log('=================================\n')
  app.quit()
})
