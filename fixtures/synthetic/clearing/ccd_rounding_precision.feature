# Synthetic Business Fixture — NOT real production or HKEX records.
# Referenced by QI Craft closeout scenario dataset (S05 Long Evidence & Rounding Family).
Feature: CCD Synthetic Precision & Rounding Convention Checks
  As a post-trade QA investigator
  I want explicit synthetic rounding-convention differences (half-up vs half-even at 2dp/4dp)
  So that multi-line calculation traces can be inspected cleanly in Single and Dual Case views

  Scenario: Validate synthetic half-up vs half-even FX conversion rounding
    Given synthetic multi-currency fee accrual legs in HKD, USD, and CNH
    When intermediate sub-legs are rounded at 2dp instead of 4dp before summation
    Then the aggregated clearing fee matches the synthetic half-up reference rule within 0.0001
