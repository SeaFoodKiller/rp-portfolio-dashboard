# Synthetic Business Fixture — NOT real production or HKEX records.
# Referenced by QI Craft closeout scenario dataset (S01-S06).
Feature: CCD Continuous Net Settlement Reconciliation (Synthetic)
  As a clearing operations QA engineer
  I want synthetic netting, collateral haircut, and obligation checks
  So that failure investigation evidence has verifiable synthetic source locations

  Background:
    Given the synthetic clearing cycle configuration is loaded
    And synthetic member books are initialized for T+0 settlement

  Scenario: Verify synthetic collateral haircut schedule baseline
    Given synthetic member M-1001 holds HKD sovereign collateral
    When the haircut tier calculation runs
    Then the net settlement obligation reconciles within 0.01 HKD

  # Synthetic placeholder lines to anchor deterministic feature line references
  # ...
  # Business Reconciliation Family (Family 1): lines 25-130
  # Case A — Business Date / Haircut Tier Reconciliation (Family 2): line 142
  #
  # (lines 22..139 synthetic scenario outline catalog)
  # 23
  # 24
  # 25
  # 26
  # 27
  # 28
  # 29
  # 30
  # 31
  # 32
  # 33
  # 34
  # 35
  # 36
  # 37
  # 38
  # 39
  # 40
  # 41
  # 42
  # 43
  # 44
  # 45
  # 46
  # 47
  # 48
  # 49
  # 50
  # 51
  # 52
  # 53
  # 54
  # 55
  # 56
  # 57
  # 58
  # 59
  # 60
  # 61
  # 62
  # 63
  # 64
  # 65
  # 66
  # 67
  # 68
  # 69
  # 70
  # 71
  # 72
  # 73
  # 74
  # 75
  # 76
  # 77
  # 78
  # 79
  # 80
  # 81
  # 82
  # 83
  # 84
  # 85
  # 86
  # 87
  # 88
  # 89
  # 90
  # 91
  # 92
  # 93
  # 94
  # 95
  # 96
  # 97
  # 98
  # 99
  # 100
  # 101
  # 102
  # 103
  # 104
  # 105
  # 106
  # 107
  # 108
  # 109
  # 110
  # 111
  # 112
  # 113
  # 114
  # 115
  # 116
  # 117
  # 118
  # 119
  # 120
  # 121
  # 122
  # 123
  # 124
  # 125
  # 126
  # 127
  # 128
  # 129
  # 130
  # 131
  # 132
  # 133
  # 134
  # 135
  # 136
  # 137
  # 138
  # 139
  Scenario: Reconcile continuous net settlement obligation under collateral haircut tier schedule [current-day-input | omnibus-seg | HKD-T0-RTGS]
    Given synthetic netting ledger input "batch_current_day_input.csv" with gross_credit=25000000.00 gross_debit=10250000.00
    When collateral haircut rate 3.6034% (531,500.00 HKD) is applied instead of expected 3.3898% (500,000.00 HKD)
    Then the net obligation delta must be within 0.01 HKD tolerance
