# Methodology

How StockLedger decides whether an allocation can go ahead, how it estimates when a resource will run out, how it projects item demand, and when it raises alerts. Everything here is implemented in `convex/`.

There is no machine learning and no AI model in this project. The Insights page (`convex/insights.ts`) is plain arithmetic on your own records, and this document says exactly which rules it uses, so you can judge how far to trust them.

[← Back to README](./README.md)

## Contents

1. [Allocation transaction](#1-allocation-transaction)
2. [Warehouse optimization](#2-warehouse-optimization)
3. [Resource depletion forecast](#3-resource-depletion-forecast)
4. [Item demand forecast](#4-item-demand-forecast)
5. [Confidence labels](#5-confidence-labels)
6. [Alert thresholds](#6-alert-thresholds)
7. [Caching and rate limiting](#7-caching-and-rate-limiting)
8. [Limitations](#8-limitations)

---

## 1. Allocation transaction

Allocating a quantity $q$ of an item to a warehouse runs as one Convex mutation, which Convex executes as a single transaction: either every change happens or none does.

1. **Warehouse check.** The warehouse must exist and belong to the organization.
2. **Capacity check.** The remaining capacity must cover the quantity:

$$q \le C_{\text{total}} - C_{\text{used}}$$

3. **Item check.** The item must exist and belong to the organization.
4. **Resource check.** For every resource $r$ linked to the item, with $n_r$ units required per item unit, the stock must cover the need:

$$S_r \ge n_r \cdot q$$

   If any resource falls short, the whole allocation is refused with a message listing each shortfall.
5. **Apply.** For each linked resource, $S_r \leftarrow S_r - n_r q$. The warehouse's used capacity becomes $C_{\text{used}} + q$. An allocation record and resource-usage history rows are written.

**Deallocation** reverses it: used capacity drops by the allocated quantity (never below 0) and each resource's stock is restored by $n_r \cdot q$, using the *current* per-unit requirement. If a item's requirement was edited after the allocation was made, the restored amount can differ from what was originally consumed.

## 2. Warehouse optimization

The optimization suggestions are threshold rules over current utilization $u = 100 \cdot C_{\text{used}} / C_{\text{total}}$:

| Condition | Result |
| :--- | :--- |
| $u > 90$ | The warehouse is "overloaded" and a critical suggestion is created |
| $u < 20$ and something is stored | The warehouse is "underutilized" |
| At least one of each | A redistribution suggestion names up to 3 of the least-utilized warehouses as targets |

**Capacity forecast.** Allocated quantity over the last 30 days gives a daily growth rate, and the free capacity across all warehouses gives the time left:

$$g = \frac{\sum_{\text{last 30 days}} q}{30},\qquad D_{\text{full}} = \left\lfloor \frac{\sum (C_{\text{total}} - C_{\text{used}})}{g} \right\rfloor$$

A forecast suggestion appears when $D_{\text{full}} < 30$ days, and it is marked critical below 7 days. This uses *allocations created* as the growth rate, not net change in stock, so deallocations are not subtracted.

## 3. Resource depletion forecast

For each resource, the app estimates how many days of stock remain from recent usage.

**Usage.** Over the last 30 days, each allocation of a linked item consumes $n_r \cdot q$ of the resource. The average daily usage is:

$$\bar{u} = \frac{\text{total usage over 30 days}}{30},\qquad D_{\text{deplete}} = \left\lfloor \frac{S_r}{\bar{u}} \right\rfloor$$

If there was no usage, no depletion date is given.

**Weighted weekly projection.** Usage is also bucketed into the last four weeks, newest first, $w_0 \dots w_3$, and combined with fixed weights that favour recent weeks:

$$\hat{w} = 0.4\,w_0 + 0.3\,w_1 + 0.2\,w_2 + 0.1\,w_3,\qquad \hat{m} = 4.3\,\hat{w}$$

The weights sum to 1, so this is a weighted average rather than a true exponentially smoothed series, even though the code comment calls it exponential.

**Trend.** The two newest weeks are compared with the two oldest:

$$\text{trend} = \begin{cases} \text{increasing} & \bar{w}_{\text{new}} > 1.15\,\bar{w}_{\text{old}} \\ \text{decreasing} & \bar{w}_{\text{new}} < 0.85\,\bar{w}_{\text{old}} \\ \text{stable} & \text{otherwise} \end{cases}$$

If the older weeks had no usage, the label is `new_usage` when there is recent usage and `no_data` otherwise.

**Severity.** `critical` if $D_{\text{deplete}} < 7$ days, `warning` if below 30 days, otherwise `healthy`.

A separate query in `resourceTracking.ts` (`predictResourceDepletion`) does a related calculation over a resource's whole usage history, with its own half-versus-half trend comparison using a 10% band.

## 4. Item demand forecast

For each item with at least two allocations, a six-month demand projection is built in two steps.

**Base daily rate.** Total allocated quantity divided by the days from the first allocation until today, with a floor of 7 days, so a burst of orders on one day is not read as a huge daily rate:

$$b = \frac{\sum q}{\max\bigl(7,\ \text{days since the first allocation}\bigr)}$$

**Seasonal adjustment.** For each of the next six calendar months, the rate is multiplied by a seasonal factor $s_m$ and by the number of days in the month:

$$\text{demand}_m = \mathrm{round}\bigl(b \cdot s_m \cdot \text{days}_m\bigr)$$

The factors are learned only from the item's own history, and only when that history spans at least 330 days. Each month's share of the average monthly total is used, limited to between 0.4 and 2.0. With less history every month uses 1.0, because a few months of data cannot say what next season looks like. The earlier built-in crop tables (Wheat, Rice, Corn, Soybean) were removed: they were guesses that applied to any item with that name, whatever the industry.

**Trend.** The allocations are split in half by order. The second half is *increasing* if its total exceeds the first by more than 10%, *decreasing* if it is more than 10% lower, otherwise *stable*.

**Double counting seasonality.** The base rate is measured from past allocations, which already contain whatever seasonality those months had, and then a seasonal factor is applied on top. Treat the projections as estimates, not promises.

## 5. Confidence labels

Confidence is simply the amount of history, not a statistical interval:

| Recent allocations | Label |
| :--- | :--- |
| 10 or more | high |
| 5 to 9 | medium |
| fewer than 5 | low |

Items with fewer than 2 allocations get `insufficient_data` and no forecast.

## 6. Alert thresholds

Alerts are raised from the write paths themselves (`checkWarehouseAlert` and `checkResourceAlert` in `convex/lib/activity.ts`), so a change that fills a warehouse or empties a resource raises the alert in the same transaction. The "check now" button in the bell and a daily job for expiring allocations cover what a write cannot see.

| Condition | Alert |
| :--- | :--- |
| Warehouse utilization at or above the organization's critical % (default 95) | Capacity warning, critical |
| Warehouse utilization at or above its warning % (default 85) | Capacity warning, warning |
| Resource stock $\le 0$ | Depletion alert, critical |
| Resource stock below its own minimum (default 50) | Low-stock alert, warning |

The two capacity percentages are set per organization in Settings. A resource can have its own minimum and a reorder quantity, which is added to the message. An identical alert is not raised again within one hour (two hours for stock) while an earlier one has not been dismissed. When the organization turned on email notifications and gave an address, every alert is also emailed.

## 7. Rate limiting

- **Writes.** `enforceRateLimit` (`convex/lib/rateLimit.ts`) is a fixed-window counter per operation and signed-in user: for example 60 allocations or item creations per minute and 30 warehouse creations or deletions per minute, 120 for anything not listed. A mutation that throws rolls back, so only successful operations use up the quota.
- **Sign-in and public forms** have their own per-address limits.
- **No cache.** The insight queries compute on every request from the organization's own rows. The old cache table was never written to, so it was removed along with the job that cleaned it.

## 8. Limitations

- **Statistics, not learning.** All constants (weights 0.4/0.3/0.2/0.1, the 90%/20%/95%/85% thresholds, the 330-day and 7-day limits) are fixed by hand and have never been validated against real farm data.
- **Short memory.** Forecasts use the last 30 days of allocations. A quiet month produces a flat forecast.
- **Allocations drive everything.** Usage is inferred from allocations, not from measured consumption.
- **Double counting** of seasonal effects (§4).
- **Concurrency.** The allocation mutation is a transaction, but the capacity and stock numbers are plain fields, so the correctness of totals depends on every change going through these mutations.
- **No access control on the server** means any caller could change stock and capacity. See the README's Security section.
