# Synthetic Business Fixture — NOT real production or HKEX records.
# Referenced by QI Craft closeout scenario dataset (S06 Case B).
Feature: CCD Batch Cutoff Snapshot Selection (Synthetic)
  As a clearing settlement developer
  I want synthetic cutoff-file selection checks
  So that stale prior-day input selection is distinguishable from haircut arithmetic errors

  Scenario: Validate current-day vs prior-day batch cutoff snapshot loader
    Given the synthetic batch cutoff loader monitors T+0 RTGS settlement batches
    When the current-day cutoff file is resolved
    Then the settlement engine must not load a stale prior-day snapshot

  # Synthetic anchor comments for Case B at line 142 (referenced by ccd-case-0211)
  # 14
  # 15
  # 16
  # 17
  # 18
  # 19
  # 20
  # 21
  # 22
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
  Scenario: Reconcile continuous net settlement obligation under collateral haircut tier schedule [prior-day-input | segregated-sub | HKD-T0-RTGS]
    Given synthetic cutoff batch loader selected "batch_prior_day_stale_cutoff.csv" instead of current-day cut
    When the obligation reconciliation compares expected 14,250,000.00 HKD against stale 13,890,000.00 HKD
    Then the net obligation delta must be within 0.01 HKD tolerance
