-- Also where a coding tool is ready and lists no model, because its provider did not say which there are.
-- Whether the one of the thread is still there shows when the tool asks it.
CREATE OR REPLACE FUNCTION offers_model(harnesses jsonb, begin jsonb) RETURNS boolean
  LANGUAGE sql IMMUTABLE SET search_path = ''
  RETURN harnesses @> jsonb_build_array(jsonb_build_object(
      'harness', begin->'harness', 'models', jsonb_build_array(jsonb_build_object('name', begin->'model'))))
    OR harnesses @> jsonb_build_array(jsonb_build_object('harness', begin->'harness', 'state', 'signed_out'))
    OR jsonb_path_exists(harnesses, '$[*] ? (@.harness == $harness && @.models.size() == 0)',
      jsonb_build_object('harness', begin->'harness'));
