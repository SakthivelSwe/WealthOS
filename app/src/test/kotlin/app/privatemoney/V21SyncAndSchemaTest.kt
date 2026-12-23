package app.privatemoney

import app.privatemoney.cloud.SyncResult
import app.privatemoney.cloud.SyncStatus
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class V21SyncAndSchemaTest {

    @Test
    fun syncStatusValuesCoverFullLifecycle() {
        val all = SyncStatus.entries.map { it.name }.toSet()
        assertTrue("SYNCED" in all)
        assertTrue("PENDING" in all)
        assertTrue("OFFLINE" in all)
        assertTrue("FAILED" in all)
        assertTrue("CONFLICT_DETECTED" in all)
    }

    @Test
    fun syncResultCarriesConflictAndPartialFailureDetails() {
        val res = SyncResult(
            isSuccess = false,
            status = SyncStatus.FAILED,
            conflictCount = 2,
            failedTables = listOf("user_net_worth_valuations"),
            errorMessage = "Partial sync failure",
        )
        assertEquals(SyncStatus.FAILED, res.status)
        assertEquals(2, res.conflictCount)
        assertEquals(listOf("user_net_worth_valuations"), res.failedTables)
    }

    @Test
    fun exportedRoomSchemasExistFromV1ToV7AndKeepAdditiveTables() {
        val schemaDir = listOf(
            File("schemas/app.privatemoney.data.local.AppDatabase"),
            File("app/schemas/app.privatemoney.data.local.AppDatabase"),
        ).firstOrNull { it.exists() }
        assertTrue("Exported Room schemas directory must exist", schemaDir != null && schemaDir.isDirectory)

        val expectedVersions = (1..7).map { File(schemaDir, "$it.json") }
        expectedVersions.forEach { file ->
            assertTrue("Missing Room schema snapshot ${file.name}", file.exists() && file.length() > 100)
        }

        val v6Json = JSONObject(expectedVersions[5].readText())
        val v7Json = JSONObject(expectedVersions[6].readText())
        assertEquals(6, v6Json.getJSONObject("database").getInt("version"))
        assertEquals(7, v7Json.getJSONObject("database").getInt("version"))

        val v6Tables = v6Json.getJSONObject("database").getJSONArray("entities").let { arr ->
            (0 until arr.length()).map { arr.getJSONObject(it).getString("tableName") }.toSet()
        }
        val v7Tables = v7Json.getJSONObject("database").getJSONArray("entities").let { arr ->
            (0 until arr.length()).map { arr.getJSONObject(it).getString("tableName") }.toSet()
        }

        // Non-destructive upgrade invariant: every v6 table still exists in v7
        assertTrue("v7 must preserve all v6 tables", v7Tables.containsAll(v6Tables))
        assertTrue("v7 must include user_net_worth_valuations", "user_net_worth_valuations" in v7Tables)
        assertTrue("v7 must include user_reconciliation_sessions", "user_reconciliation_sessions" in v7Tables)
    }
}
