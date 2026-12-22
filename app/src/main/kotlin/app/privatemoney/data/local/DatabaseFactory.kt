package app.privatemoney.data.local

import android.content.Context
import androidx.room.Room
import app.privatemoney.security.DatabaseKeyProvider
import net.zetetic.database.sqlcipher.SQLiteConnection
import net.zetetic.database.sqlcipher.SQLiteDatabase
import net.zetetic.database.sqlcipher.SQLiteDatabaseHook
import net.zetetic.database.sqlcipher.SupportOpenHelperFactory

object DatabaseFactory {
    private const val DB_NAME = "pmos.db"

    /**
     * Opens the SQLCipher AES-256 encrypted Room database.
     * Ensures the Keystore-wrapped 32-byte key is active BEFORE zeroing temporary caller buffers,
     * and transparently re-keys legacy databases created under earlier versions where lazy Room
     * opening occurred after key zeroing.
     */
    fun create(context: Context, keyProvider: DatabaseKeyProvider): AppDatabase {
        System.loadLibrary("sqlcipher")
        val appContext = context.applicationContext
        val rawKey = keyProvider.getOrCreate()
        val roomKey = rawKey.copyOf()
        val dbFile = appContext.getDatabasePath(DB_NAME)

        val hook = object : SQLiteDatabaseHook {
            override fun preKey(connection: SQLiteConnection?) = Unit
            override fun postKey(connection: SQLiteConnection?) {
                runCatching {
                    connection?.executeRaw("PRAGMA cipher_memory_security = ON;", null, null)
                }
            }
        }

        try {
            if (dbFile.exists() && dbFile.length() > 0L) {
                rekeyLegacyZeroKeyDatabaseIfNeeded(dbFile.absolutePath, rawKey, hook)
            }

            val factory = SupportOpenHelperFactory(roomKey, hook, false, 0)
            val db = Room.databaseBuilder(appContext, AppDatabase::class.java, DB_NAME)
                .openHelperFactory(factory)
                .build()

            // Force immediate open & cipher verification instead of deferring silently
            db.openHelper.writableDatabase.query("SELECT count(*) FROM sqlite_master").use { cursor ->
                cursor.moveToFirst()
            }
            return db
        } finally {
            rawKey.fill(0)
        }
    }

    private fun rekeyLegacyZeroKeyDatabaseIfNeeded(
        dbPath: String,
        targetKey: ByteArray,
        hook: SQLiteDatabaseHook,
    ) {
        val openedWithTarget = runCatching {
            val db = SQLiteDatabase.openDatabase(
                dbPath,
                targetKey.copyOf(),
                null,
                SQLiteDatabase.OPEN_READWRITE,
                null,
                hook,
            )
            db.rawQuery("SELECT count(*) FROM sqlite_master", null).use { it.moveToFirst() }
            db.close()
            true
        }.getOrDefault(false)

        if (openedWithTarget) return

        // Attempt recovery from legacy all-zero passphrase caused by pre-open array zeroing
        val legacyZeroKey = ByteArray(targetKey.size) { 0 }
        try {
            val legacyDb = SQLiteDatabase.openDatabase(
                dbPath,
                legacyZeroKey,
                null,
                SQLiteDatabase.OPEN_READWRITE,
                null,
                hook,
            )
            try {
                legacyDb.rawQuery("SELECT count(*) FROM sqlite_master", null).use { it.moveToFirst() }
                legacyDb.changePassword(targetKey.copyOf())
                legacyDb.rawQuery("PRAGMA wal_checkpoint(TRUNCATE);", null).use { it.moveToFirst() }
            } finally {
                legacyDb.close()
            }
        } catch (_: Exception) {
            // If legacy zero-key does not open it either, Room open below will surface the authentic error
        } finally {
            legacyZeroKey.fill(0)
        }
    }
}
