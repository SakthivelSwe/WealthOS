package app.privatemoney.data.local

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import kotlinx.coroutines.flow.Flow

@Dao
interface LifeEventDao {
    // --- Events ---
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertEvent(event: LifeEventEntity)

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun restoreEvents(events: List<LifeEventEntity>): List<Long>

    @Query("SELECT * FROM life_event WHERE deletedAt IS NULL ORDER BY CASE WHEN status = 'ACTIVE' THEN 0 ELSE 1 END, updatedAt DESC")
    fun observeEvents(): Flow<List<LifeEventEntity>>

    @Query("SELECT * FROM life_event WHERE id = :id AND deletedAt IS NULL LIMIT 1")
    suspend fun getEvent(id: String): LifeEventEntity?

    @Query("SELECT * FROM life_event")
    suspend fun getAllEventsForBackup(): List<LifeEventEntity>

    @Query("UPDATE life_event SET status = :status, updatedAt = :updatedAt WHERE id = :id")
    suspend fun updateEventStatus(id: String, status: String, updatedAt: Long)

    // --- Event Milestone Dates ---
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertDate(date: LifeEventDateEntity)

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun restoreDates(dates: List<LifeEventDateEntity>): List<Long>

    @Query("SELECT * FROM life_event_date WHERE deletedAt IS NULL ORDER BY sortOrder ASC, eventDate ASC")
    fun observeDates(): Flow<List<LifeEventDateEntity>>

    @Query("SELECT * FROM life_event_date")
    suspend fun getAllDatesForBackup(): List<LifeEventDateEntity>

    @Query("UPDATE life_event_date SET deletedAt = :at, updatedAt = :at WHERE id = :id")
    suspend fun softDeleteDate(id: String, at: Long)

    // --- Categories ---
    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insertCategoriesIgnore(categories: List<LifeEventCategoryEntity>): List<Long>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertCategory(category: LifeEventCategoryEntity)

    @Query("SELECT * FROM life_event_category WHERE archived = 0 ORDER BY sortOrder ASC, name ASC")
    fun observeCategories(): Flow<List<LifeEventCategoryEntity>>

    @Query("SELECT COUNT(*) FROM life_event_category")
    suspend fun categoryCount(): Int

    @Query("SELECT * FROM life_event_category")
    suspend fun getAllCategoriesForBackup(): List<LifeEventCategoryEntity>

    // --- Category Budgets ---
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertCategoryBudget(budget: LifeEventCategoryBudgetEntity)

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun restoreCategoryBudgets(budgets: List<LifeEventCategoryBudgetEntity>): List<Long>

    @Query("SELECT * FROM life_event_category_budget")
    fun observeCategoryBudgets(): Flow<List<LifeEventCategoryBudgetEntity>>

    @Query("SELECT * FROM life_event_category_budget")
    suspend fun getAllCategoryBudgetsForBackup(): List<LifeEventCategoryBudgetEntity>

    // --- Vendors ---
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertVendor(vendor: LifeEventVendorEntity)

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun restoreVendors(vendors: List<LifeEventVendorEntity>): List<Long>

    @Query("SELECT * FROM life_event_vendor WHERE deletedAt IS NULL ORDER BY updatedAt DESC")
    fun observeVendors(): Flow<List<LifeEventVendorEntity>>

    @Query("SELECT * FROM life_event_vendor")
    suspend fun getAllVendorsForBackup(): List<LifeEventVendorEntity>

    @Query("UPDATE life_event_vendor SET deletedAt = :at, updatedAt = :at WHERE id = :id")
    suspend fun softDeleteVendor(id: String, at: Long)

    // --- Expenses ---
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertExpense(expense: LifeEventExpenseEntity)

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun restoreExpenses(expenses: List<LifeEventExpenseEntity>): List<Long>

    @Query("SELECT * FROM life_event_expense WHERE deletedAt IS NULL ORDER BY updatedAt DESC")
    fun observeExpenses(): Flow<List<LifeEventExpenseEntity>>

    @Query("SELECT * FROM life_event_expense WHERE id = :id AND deletedAt IS NULL LIMIT 1")
    suspend fun getExpense(id: String): LifeEventExpenseEntity?

    @Query("SELECT * FROM life_event_expense")
    suspend fun getAllExpensesForBackup(): List<LifeEventExpenseEntity>

    @Query("UPDATE life_event_expense SET deletedAt = :at, updatedAt = :at WHERE id = :id")
    suspend fun softDeleteExpense(id: String, at: Long)

    @Query("UPDATE life_event_expense SET status = :status, updatedAt = :at WHERE id = :id")
    suspend fun updateExpenseStatus(id: String, status: String, at: Long)

    // --- Payments ---
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertPayment(payment: LifeEventPaymentEntity)

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun restorePayments(payments: List<LifeEventPaymentEntity>): List<Long>

    @Query("SELECT * FROM life_event_payment WHERE deletedAt IS NULL ORDER BY paymentDate DESC, createdAt DESC")
    fun observePayments(): Flow<List<LifeEventPaymentEntity>>

    @Query("SELECT * FROM life_event_payment WHERE expenseId = :expenseId AND deletedAt IS NULL ORDER BY paymentDate ASC, createdAt ASC")
    suspend fun getPaymentsForExpense(expenseId: String): List<LifeEventPaymentEntity>

    @Query("SELECT * FROM life_event_payment")
    suspend fun getAllPaymentsForBackup(): List<LifeEventPaymentEntity>

    @Query("UPDATE life_event_payment SET deletedAt = :at, updatedAt = :at WHERE id = :id")
    suspend fun softDeletePayment(id: String, at: Long)

    // --- Contributions ---
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertContribution(contribution: LifeEventContributionEntity)

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun restoreContributions(contributions: List<LifeEventContributionEntity>): List<Long>

    @Query("SELECT * FROM life_event_contribution WHERE deletedAt IS NULL ORDER BY updatedAt DESC")
    fun observeContributions(): Flow<List<LifeEventContributionEntity>>

    @Query("SELECT * FROM life_event_contribution WHERE id = :id AND deletedAt IS NULL LIMIT 1")
    suspend fun getContribution(id: String): LifeEventContributionEntity?

    @Query("SELECT * FROM life_event_contribution")
    suspend fun getAllContributionsForBackup(): List<LifeEventContributionEntity>

    @Query("UPDATE life_event_contribution SET deletedAt = :at, updatedAt = :at WHERE id = :id")
    suspend fun softDeleteContribution(id: String, at: Long)

    // --- Savings Allocations ---
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertSavingsAllocation(allocation: LifeEventSavingsAllocationEntity)

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun restoreSavingsAllocations(allocations: List<LifeEventSavingsAllocationEntity>): List<Long>

    @Query("SELECT * FROM life_event_savings_allocation WHERE deletedAt IS NULL ORDER BY month ASC, updatedAt DESC")
    fun observeSavingsAllocations(): Flow<List<LifeEventSavingsAllocationEntity>>

    @Query("SELECT * FROM life_event_savings_allocation")
    suspend fun getAllSavingsAllocationsForBackup(): List<LifeEventSavingsAllocationEntity>

    @Query("UPDATE life_event_savings_allocation SET deletedAt = :at, updatedAt = :at WHERE id = :id")
    suspend fun softDeleteSavingsAllocation(id: String, at: Long)

    // --- Funding Scenarios ---
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertFundingScenario(scenario: LifeEventFundingScenarioEntity)

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun restoreFundingScenarios(scenarios: List<LifeEventFundingScenarioEntity>): List<Long>

    @Query("SELECT * FROM life_event_funding_scenario WHERE deletedAt IS NULL ORDER BY updatedAt DESC")
    fun observeFundingScenarios(): Flow<List<LifeEventFundingScenarioEntity>>

    @Query("SELECT * FROM life_event_funding_scenario")
    suspend fun getAllFundingScenariosForBackup(): List<LifeEventFundingScenarioEntity>

    @Query("UPDATE life_event_funding_scenario SET deletedAt = :at, updatedAt = :at WHERE id = :id")
    suspend fun softDeleteFundingScenario(id: String, at: Long)

    // --- Loan Offers ---
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertLoanOffer(offer: LifeEventLoanOfferEntity)

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun restoreLoanOffers(offers: List<LifeEventLoanOfferEntity>): List<Long>

    @Query("SELECT * FROM life_event_loan_offer WHERE deletedAt IS NULL ORDER BY updatedAt DESC")
    fun observeLoanOffers(): Flow<List<LifeEventLoanOfferEntity>>

    @Query("SELECT * FROM life_event_loan_offer")
    suspend fun getAllLoanOffersForBackup(): List<LifeEventLoanOfferEntity>

    @Query("UPDATE life_event_loan_offer SET deletedAt = :at, updatedAt = :at WHERE id = :id")
    suspend fun softDeleteLoanOffer(id: String, at: Long)

    // --- Attachments ---
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAttachment(attachment: LifeEventAttachmentEntity)

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun restoreAttachments(attachments: List<LifeEventAttachmentEntity>): List<Long>

    @Query("SELECT * FROM life_event_attachment WHERE deletedAt IS NULL ORDER BY createdAt DESC")
    fun observeAttachments(): Flow<List<LifeEventAttachmentEntity>>

    @Query("SELECT * FROM life_event_attachment")
    suspend fun getAllAttachmentsForBackup(): List<LifeEventAttachmentEntity>

    @Query("UPDATE life_event_attachment SET deletedAt = :at WHERE id = :id")
    suspend fun softDeleteAttachment(id: String, at: Long)
}
