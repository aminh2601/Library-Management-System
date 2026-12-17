-- Base Reference Data & Business Rule Policies

INSERT INTO roles (name) VALUES ('admin'), ('librarian'), ('member');

INSERT INTO library_policies (policy_key, policy_value, description) VALUES
  ('loan_days', '14', 'Default print loan duration in days'),
  ('max_renewals', '1', 'Maximum renewals permitted per open loan'),
  ('renewal_days', '7', 'Extension days added per successful renewal'),
  ('fine_per_day_vnd', '2000', 'Overdue fine per late day in VND'),
  ('max_active_loans', '5', 'Maximum concurrent open print loans per member');
