import { useCallback, useEffect, useState } from "react";
import MasterListShell from "../../components/masters/MasterListShell";
import StatusBadge from "../../components/ui/StatusBadge";
import AreaForm from "./AreaForm";
import { deleteHeadQuarter, listHeadQuarters } from "./AreaMasterService";

const columns = [
  { key: "name", label: "Head Quarter" },
  { key: "areas", label: "Areas" },
  { key: "status", label: "Status" },
];

export default function HeadQuarterMaster() {
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(1);
  const [limit] = useState(10);
  const [filter, setFilter] = useState("");
  const [total, setTotal] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [showForm, setShowForm] = useState(false);

  const load = useCallback(() => {
    listHeadQuarters(page, limit, filter)
      .then((res) => {
        setRows(res.data.data || []);
        setTotal(res.data.total || 0);
      })
      .catch((err) => alert(err.response?.data?.error || "Failed to load head quarters"));
  }, [page, limit, filter]);

  useEffect(() => {
    load();
  }, [load]);

  const handleDelete = async (id) => {
    if (!window.confirm("Delete this head quarter?")) return;
    try {
      await deleteHeadQuarter(id);
      load();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to delete head quarter");
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / limit) || 1);

  return (
    <MasterListShell
      title="Head Quarter Master"
      subtitle="Manage head quarters, their areas, and representative assignments."
      searchPlaceholder="Search head quarters..."
      searchValue={filter}
      onSearchChange={(value) => {
        setFilter(value);
        setPage(1);
      }}
      addLabel="+ Add Head Quarter"
      onAdd={() => {
        setSelectedId(null);
        setShowForm(true);
      }}
      showForm={showForm}
      form={
        <AreaForm
          selectedId={selectedId}
          onSuccess={() => {
            setShowForm(false);
            load();
          }}
          onCancel={() => setShowForm(false)}
        />
      }
      columns={columns}
      rows={rows}
      emptyMessage="No head quarters found. Add a head quarter to get started."
      page={page}
      totalPages={totalPages}
      total={total}
      limit={limit}
      onPrev={() => setPage(page - 1)}
      onNext={() => setPage(page + 1)}
      onEdit={(row) => {
        setSelectedId(row.id);
        setShowForm(true);
      }}
      onDelete={handleDelete}
      renderCells={(row) => (
        <>
          <td className="fw-semibold">{row.name}</td>
          <td>{(row.areas || []).length}</td>
          <td>
            <StatusBadge active={row.status === "active"} />
          </td>
        </>
      )}
    />
  );
}
