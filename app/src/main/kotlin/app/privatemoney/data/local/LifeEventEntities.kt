package app.privatemoney.data.local

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(
    tableName = "life_event",
    indices = [Index("status"), Index("primaryDate")],
)
data class LifeEventEntity(
    @PrimaryKey val id: String,
    val eventType: String,
    val name: String,
    val primaryDate: String? = null,
    val city: String? = null,
    val venue: String? = null,
    val currency: String = "INR",
    val estimatedBudgetMinor: Long = 0L,
    val personalSavingsMinor: Long = 0L,
    val monthlySavingCapacityMinor: Long = 0L,
    val familyContributionExpectationMinor: Long = 0L,
    val additionalFundingReqMinor: Long = 0L,
    val notes: String? = null,
    val status: String = "ACTIVE",
    val linkedAccountId: String? = null,
    val linkedGoalId: String? = null,
    val createdAt: Long,
    val updatedAt: Long,
    val deletedAt: Long? = null,
)

@Entity(
    tableName = "life_event_date",
    indices = [Index("eventId")],
)
data class LifeEventDateEntity(
    @PrimaryKey val id: String,
    val eventId: String,
    val label: String,
    val eventDate: String,
    val notes: String? = null,
    val sortOrder: Int = 0,
    val createdAt: Long,
    val updatedAt: Long,
    val deletedAt: Long? = null,
)

@Entity(
    tableName = "life_event_category",
    indices = [Index("groupCode")],
)
data class LifeEventCategoryEntity(
    @PrimaryKey val id: String,
    val groupCode: String,
    val name: String,
    val isCustom: Boolean = false,
    val sortOrder: Int = 0,
    val archived: Boolean = false,
    val createdAt: Long,
    val updatedAt: Long,
)

@Entity(
    tableName = "life_event_category_budget",
    indices = [Index("eventId"), Index("eventId", "categoryId", unique = true)],
)
data class LifeEventCategoryBudgetEntity(
    @PrimaryKey val id: String,
    val eventId: String,
    val categoryId: String,
    val allocatedMinor: Long = 0L,
    val notes: String? = null,
    val createdAt: Long,
    val updatedAt: Long,
)

@Entity(
    tableName = "life_event_vendor",
    indices = [Index("eventId")],
)
data class LifeEventVendorEntity(
    @PrimaryKey val id: String,
    val eventId: String,
    val name: String,
    val categoryId: String? = null,
    val contactNumber: String? = null,
    val location: String? = null,
    val quotedMinor: Long = 0L,
    val agreedMinor: Long = 0L,
    val dueDate: String? = null,
    val agreementNotes: String? = null,
    val rating: Int? = null,
    val createdAt: Long,
    val updatedAt: Long,
    val deletedAt: Long? = null,
)

@Entity(
    tableName = "life_event_expense",
    indices = [Index("eventId"), Index("categoryId"), Index("vendorId"), Index("dueDate")],
)
data class LifeEventExpenseEntity(
    @PrimaryKey val id: String,
    val eventId: String,
    val categoryId: String,
    val vendorId: String? = null,
    val title: String,
    val estimatedMinor: Long = 0L,
    val agreedMinor: Long = 0L,
    val status: String = "PLANNED",
    val expenseDate: String? = null,
    val dueDate: String? = null,
    val paymentMethod: String? = null,
    val paymentAccountId: String? = null,
    val invoiceNumber: String? = null,
    val notes: String? = null,
    val isActual: Boolean = false,
    val createdAt: Long,
    val updatedAt: Long,
    val deletedAt: Long? = null,
)

@Entity(
    tableName = "life_event_payment",
    indices = [Index("eventId"), Index("expenseId"), Index("txnId")],
)
data class LifeEventPaymentEntity(
    @PrimaryKey val id: String,
    val eventId: String,
    val expenseId: String,
    val txnId: String? = null,
    val paymentKind: String,
    val amountMinor: Long,
    val paymentDate: String,
    val paymentMethod: String? = null,
    val accountId: String? = null,
    val referenceNote: String? = null,
    val createdAt: Long,
    val updatedAt: Long,
    val deletedAt: Long? = null,
)

@Entity(
    tableName = "life_event_contribution",
    indices = [Index("eventId"), Index("txnId")],
)
data class LifeEventContributionEntity(
    @PrimaryKey val id: String,
    val eventId: String,
    val contributorName: String,
    val relationshipLabel: String? = null,
    val expectedMinor: Long = 0L,
    val receivedMinor: Long = 0L,
    val contributionDate: String? = null,
    val method: String? = null,
    val accountId: String? = null,
    val txnId: String? = null,
    val status: String = "EXPECTED",
    val notes: String? = null,
    val createdAt: Long,
    val updatedAt: Long,
    val deletedAt: Long? = null,
)

@Entity(
    tableName = "life_event_savings_allocation",
    indices = [Index("eventId"), Index("month"), Index("txnId")],
)
data class LifeEventSavingsAllocationEntity(
    @PrimaryKey val id: String,
    val eventId: String,
    val month: String,
    val plannedMinor: Long = 0L,
    val actualSavedMinor: Long = 0L,
    val fromAccountId: String? = null,
    val toAccountId: String? = null,
    val goalId: String? = null,
    val txnId: String? = null,
    val allocationDate: String? = null,
    val notes: String? = null,
    val createdAt: Long,
    val updatedAt: Long,
    val deletedAt: Long? = null,
)

@Entity(
    tableName = "life_event_funding_scenario",
    indices = [Index("eventId")],
)
data class LifeEventFundingScenarioEntity(
    @PrimaryKey val id: String,
    val eventId: String,
    val name: String,
    val personalSavingsMinor: Long = 0L,
    val monthlySavingsMinor: Long = 0L,
    val savingMonths: Int = 0,
    val confirmedContributionsMinor: Long = 0L,
    val eligibleCashMinor: Long = 0L,
    val loanPrincipalMinor: Long = 0L,
    val otherFundingMinor: Long = 0L,
    val otherFundingLabel: String? = null,
    val notes: String? = null,
    val isSelected: Boolean = false,
    val createdAt: Long,
    val updatedAt: Long,
    val deletedAt: Long? = null,
)

@Entity(
    tableName = "life_event_loan_offer",
    indices = [Index("eventId")],
)
data class LifeEventLoanOfferEntity(
    @PrimaryKey val id: String,
    val eventId: String,
    val lenderLabel: String,
    val principalMinor: Long,
    val annualRateBps: Int = 0,
    val tenureMonths: Int,
    val processingFeeMinor: Long = 0L,
    val gstOnFeeBps: Int = 0,
    val additionalChargesMinor: Long = 0L,
    val repaymentMethod: String = "REDUCING_BALANCE",
    val firstPaymentDate: String? = null,
    val notes: String? = null,
    val createdAt: Long,
    val updatedAt: Long,
    val deletedAt: Long? = null,
)

@Entity(
    tableName = "life_event_attachment",
    indices = [Index("eventId"), Index("expenseId"), Index("vendorId")],
)
data class LifeEventAttachmentEntity(
    @PrimaryKey val id: String,
    val eventId: String,
    val expenseId: String? = null,
    val vendorId: String? = null,
    val fileName: String,
    val mimeType: String,
    val byteSize: Long,
    val storagePath: String? = null,
    val localUri: String? = null,
    val createdAt: Long,
    val deletedAt: Long? = null,
)
