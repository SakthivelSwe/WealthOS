package app.privatemoney

import android.content.Context
import android.content.ContextWrapper
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import app.privatemoney.data.AppSettings
import app.privatemoney.data.local.DatabaseFactory
import app.privatemoney.security.DatabaseKeyProvider
import net.zetetic.database.sqlcipher.SQLiteDatabase
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

@RunWith(AndroidJUnit4::class)
class DatabaseSecurityInstrumentedTest {

    /**
     * Wraps applicationContext so DatabaseFactory tests operate on an isolated directory
     * without touching the running Application singleton's open Room database file.
     */
    private class IsolatedDbContext(base: Context, private val dir: File) : ContextWrapper(base) {
        override fun getApplicationContext(): Context = this
        override fun getDatabasePath(name: String): File = File(dir, name).also { it.parentFile?.mkdirs() }
    }

    @Test
    fun sqlcipherDatabaseUsesKeystoreKeyAndMigratesLegacyZeroKey() {
        val baseContext = ApplicationProvider.getApplicationContext<Context>()
        System.loadLibrary("sqlcipher")

        val testDir = File(baseContext.cacheDir, "sqlcipher_security_test_${System.currentTimeMillis()}").apply {
            mkdirs()
        }
        try {
            val isoContext = IsolatedDbContext(baseContext, testDir)
            val dbFile = isoContext.getDatabasePath("pmos.db")
            val keyProvider = DatabaseKeyProvider(baseContext)

            val db = DatabaseFactory.create(isoContext, keyProvider)
            db.close()

            assertTrue("pmos.db must exist after creation", dbFile.exists())

            // 1. Verify raw header is NOT plaintext SQLite
            val header = dbFile.inputStream().use { ins ->
                val buf = ByteArray(16)
                ins.read(buf)
                String(buf, Charsets.US_ASCII)
            }
            assertFalse("pmos.db must NOT begin with plaintext SQLite header", header.startsWith("SQLite format 3"))

            // 2. Verify all-zero 32-byte key CANNOT open the Keystore-encrypted DB
            val openedWithZeroKey = runCatching {
                val zdb = SQLiteDatabase.openDatabase(
                    dbFile.absolutePath,
                    ByteArray(32),
                    null,
                    SQLiteDatabase.OPEN_READWRITE,
                    null,
                    null,
                )
                zdb.rawQuery("SELECT count(*) FROM sqlite_master", null).use { it.moveToFirst() }
                zdb.close()
                true
            }.getOrDefault(false)
            assertFalse("pmos.db must reject all-zero passphrase", openedWithZeroKey)

            // 3. Legacy zero-key upgrade path: create a DB with 0x00*32, reopen via DatabaseFactory, verify re-key
            dbFile.delete()
            File(dbFile.absolutePath + "-wal").delete()
            File(dbFile.absolutePath + "-shm").delete()

            val legacyDb = SQLiteDatabase.openOrCreateDatabase(dbFile.absolutePath, ByteArray(32), null, null, null)
            legacyDb.execSQL("CREATE TABLE IF NOT EXISTS legacy_check (id INTEGER PRIMARY KEY)")
            legacyDb.execSQL("INSERT INTO legacy_check (id) VALUES (42)")
            legacyDb.close()

            val upgradedRoomDb = DatabaseFactory.create(isoContext, keyProvider)
            upgradedRoomDb.openHelper.writableDatabase.query("SELECT id FROM legacy_check").use { c ->
                assertTrue("Migrated legacy row must be readable", c.moveToFirst())
                assertEquals(42, c.getInt(0))
            }
            upgradedRoomDb.close()

            val stillAcceptsZeroKey = runCatching {
                val zdb = SQLiteDatabase.openDatabase(
                    dbFile.absolutePath,
                    ByteArray(32),
                    null,
                    SQLiteDatabase.OPEN_READWRITE,
                    null,
                    null,
                )
                zdb.rawQuery("SELECT count(*) FROM sqlite_master", null).use { it.moveToFirst() }
                zdb.close()
                true
            }.getOrDefault(false)
            assertFalse("Upgraded legacy DB must no longer open with all-zero key", stillAcceptsZeroKey)
        } finally {
            testDir.deleteRecursively()
        }
    }

    @Test
    fun appSettingsEncryptsSensitiveCloudKeysAndMasksByDefault() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val isolatedPrefsContext = object : ContextWrapper(context) {
            override fun getApplicationContext(): Context = this
            override fun getSharedPreferences(name: String, mode: Int) =
                context.getSharedPreferences("${name}_test", mode)
        }
        val settings = AppSettings(isolatedPrefsContext)
        settings.resetAllPreferences()

        assertTrue("Screenshots must be blocked by default", settings.blockScreenshots)
        settings.supabaseAccessToken = "test_secret_token_abc"
        val rawPrefs = isolatedPrefsContext.getSharedPreferences("pmos_settings", Context.MODE_PRIVATE)
        assertTrue("Encrypted preference entry must exist", rawPrefs.contains("enc_supabase_access_token"))
        assertFalse(
            "Plaintext access token must not be written into SharedPreferences",
            rawPrefs.all.values.any { it.toString().contains("test_secret_token_abc") }
        )
        assertEquals("test_secret_token_abc", settings.supabaseAccessToken)
    }
}
